-- Proteção contra marcação dupla simultânea: o banco recusa (23P01) duas consultas SCHEDULED sobrepostas do mesmo profissional.
CREATE EXTENSION IF NOT EXISTS btree_gist;--> statement-breakpoint
ALTER TABLE "appointments"
  ADD CONSTRAINT "no_overlapping_scheduled_appointments"
  EXCLUDE USING gist (
    "professional_id" WITH =,
    tstzrange("starts_at", "ends_at", '[)') WITH &&
  )
  WHERE ("status" = 'SCHEDULED');
