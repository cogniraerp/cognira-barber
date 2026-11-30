import { Injectable } from '@nestjs/common';
import type { MessageChannel, MessageEvent } from '../../generated/prisma/enums';
import { RequestContext } from '../../common/request-context/request-context';
import type { Tx } from '../../infra/prisma/prisma.service';
import { normalizePhone } from '../appointments/phone';
import { readNotificationSettings } from '../shop/settings.schemas';
import { PushService } from './push.service';

/** Cambios de una cita que disparan mensajes. */
export type AppointmentChange = 'created' | 'confirmed' | 'rescheduled' | 'canceled';

const CHANNELS: MessageChannel[] = ['whatsapp', 'email'];
const TEAM_CHANNELS: MessageChannel[] = ['whatsapp', 'email', 'push'];

/**
 * Encola mensajes y recordatorios DENTRO de la transacción que modifica la cita:
 * si la cita se confirma, sus mensajes existen; si hay rollback, tampoco hay mensajes.
 * El envío real lo hace el worker (Dispatcher), que renderiza la plantilla en el momento de enviar.
 */
@Injectable()
export class NotificationsService {
  constructor(private readonly push: PushService) {}

  async onAppointment(
    tx: Tx,
    change: AppointmentChange,
    appointmentId: string,
    now = new Date(),
  ): Promise<void> {
    const a = await tx.appointment.findUniqueOrThrow({
      where: { id: appointmentId },
      select: {
        id: true,
        barbershopId: true,
        status: true,
        source: true,
        startAt: true,
        customer: { select: { id: true, phoneE164: true, email: true, waOptIn: true } },
        staff: {
          select: {
            membership: {
              select: {
                status: true,
                deletedAt: true,
                user: { select: { id: true, email: true, phone: true } },
              },
            },
          },
        },
      },
    });
    const settings = readNotificationSettings(
      (
        await tx.barbershopSettings.findUnique({
          where: { barbershopId: a.barbershopId },
          select: { notifications: true },
        })
      )?.notifications,
    );
    const rows: Array<{
      event: MessageEvent;
      channel: MessageChannel;
      to: string;
      recipientKind: 'customer' | 'staff';
      scheduledFor: Date;
      dedupeKey: string | null;
    }> = [];
    const toCustomer = (
      event: MessageEvent,
      at: Date = now,
      dedupeKey: (ch: MessageChannel) => string | null = () => null,
    ) => {
      if (!a.customer) return;
      for (const ch of CHANNELS) {
        if (
          !(settings.events as Partial<Record<MessageEvent, Record<MessageChannel, boolean>>>)[
            event
          ]?.[ch]
        )
          continue;
        const to =
          ch === 'whatsapp' ? (a.customer.waOptIn ? a.customer.phoneE164 : null) : a.customer.email;
        if (to)
          rows.push({
            event,
            channel: ch,
            to,
            recipientKind: 'customer',
            scheduledFor: at,
            dedupeKey: dedupeKey(ch),
          });
      }
    };

    // Un walk-in está en el local: no tiene sentido confirmarle por WhatsApp.
    const walkIn = a.source === 'walk_in';

    if (change === 'created' && !walkIn)
      toCustomer(a.status === 'pending' ? 'booking_requested' : 'booking_confirmed');

    // Equipo: cita nueva (también las que crea el dueño en la agenda), reprogramada o cancelada.
    const teamEvent: MessageEvent | null =
      change === 'created' && !walkIn
        ? 'staff_new_booking'
        : change === 'rescheduled'
          ? 'staff_rescheduled'
          : change === 'canceled'
            ? 'staff_canceled'
            : null;
    if (teamEvent) {
      const people = await this.teamRecipients(tx, a, settings.team);
      // Push solo a quien activó las notificaciones en algún teléfono (el destino es su usuario).
      const withPush = settings.team.push
        ? await this.push.usersWithDevices(people.map((m) => m.userId))
        : new Set<string>();
      for (const m of people) {
        for (const ch of TEAM_CHANNELS) {
          if (ch !== 'push' && !settings.team[ch]) continue;
          const to =
            ch === 'whatsapp'
              ? m.phone
                ? normalizePhone(m.phone)
                : null
              : ch === 'email'
                ? m.email
                : withPush.has(m.userId)
                  ? m.userId
                  : null;
          if (to)
            rows.push({
              event: teamEvent,
              channel: ch,
              to,
              recipientKind: 'staff',
              scheduledFor: now,
              // Uno por persona, canal y versión de la cita (un doble disparo no duplica).
              dedupeKey: `${teamEvent}:${ch}:${m.userId}:${a.id}:${a.startAt.getTime()}`,
            });
        }
      }
    }
    if (change === 'confirmed') toCustomer('booking_confirmed');
    if (change === 'rescheduled') toCustomer('rescheduled');
    if (change === 'canceled') toCustomer('canceled');

    // Recordatorios: se rehacen en cada cambio (los viejos sin enviar se descartan).
    await tx.messageLog.deleteMany({
      where: {
        barbershopId: a.barbershopId,
        appointmentId: a.id,
        event: 'reminder',
        status: 'queued',
      },
    });
    if (a.status === 'confirmed' && change !== 'canceled') {
      for (const h of settings.reminderHours) {
        const at = new Date(a.startAt.getTime() - h * 3_600_000);
        if (at.getTime() <= now.getTime() + 5 * 60_000) continue; // demasiado cerca: no tiene sentido
        // La clave incluye el inicio: si se reprograma de vuelta a una hora cuyo recordatorio ya salió, no se duplica.
        toCustomer('reminder', at, (ch) => `reminder:${h}:${ch}:${a.id}:${a.startAt.getTime()}`);
      }
    }

    if (rows.length) {
      await tx.messageLog.createMany({
        data: rows.map((r) => ({
          ...r,
          barbershopId: a.barbershopId,
          appointmentId: a.id,
          customerId: r.recipientKind === 'customer' ? (a.customer?.id ?? null) : null,
          provider: 'pending',
          status: 'queued' as const,
        })),
        skipDuplicates: true,
      });
    }
  }

  /**
   * A quién del equipo se avisa: el barbero de la cita y/o el dueño y los administradores activos.
   * Nunca a quien hizo el cambio (si el dueño agenda, no se avisa a sí mismo).
   */
  private async teamRecipients(
    tx: Tx,
    a: {
      barbershopId: string;
      staff: {
        membership: {
          status: string;
          deletedAt: Date | null;
          user: { id: string; email: string; phone: string | null } | null;
        } | null;
      };
    },
    team: { barber: boolean; admins: boolean },
  ): Promise<Array<{ userId: string; email: string; phone: string | null }>> {
    const out = new Map<string, { userId: string; email: string; phone: string | null }>();
    const m = a.staff.membership;
    if (team.barber && m?.user && m.status === 'active' && !m.deletedAt)
      out.set(m.user.id, { userId: m.user.id, email: m.user.email, phone: m.user.phone });
    if (team.admins) {
      const admins = await tx.membership.findMany({
        where: {
          barbershopId: a.barbershopId,
          role: { in: ['owner', 'admin'] },
          status: 'active',
          deletedAt: null,
          userId: { not: null },
        },
        select: { user: { select: { id: true, email: true, phone: true } } },
      });
      for (const x of admins)
        if (x.user)
          out.set(x.user.id, { userId: x.user.id, email: x.user.email, phone: x.user.phone });
    }
    const actor = RequestContext.get()?.userId;
    if (actor) out.delete(actor);
    return [...out.values()];
  }
}
