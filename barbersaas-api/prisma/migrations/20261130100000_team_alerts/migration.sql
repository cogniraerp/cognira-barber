-- Avisos al equipo (barbero asignado, dueño y administradores) cuando cambia una cita.
-- Solo agrega valores al enum: no toca datos existentes.
ALTER TYPE "message_event" ADD VALUE IF NOT EXISTS 'staff_rescheduled';
ALTER TYPE "message_event" ADD VALUE IF NOT EXISTS 'staff_canceled';
