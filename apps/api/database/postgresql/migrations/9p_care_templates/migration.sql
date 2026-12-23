-- Reusable plant-care text. Applying a template copies its values; no product refers to a row here.
CREATE TABLE public."CareTemplate" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "name" TEXT NOT NULL,
  "light" TEXT,
  "lightAr" TEXT,
  "watering" TEXT,
  "wateringAr" TEXT,
  "humidity" TEXT,
  "humidityAr" TEXT,
  "soil" TEXT,
  "soilAr" TEXT,
  "temperature" TEXT,
  "temperatureAr" TEXT,
  "careLevel" TEXT CHECK ("careLevel" IN ('easy', 'moderate', 'demanding')),
  "handlingNote" TEXT,
  "handlingNoteAr" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE UNIQUE INDEX "CareTemplate_name_key" ON public."CareTemplate" (lower("name"));

-- Admin-only data: keep it away from the Supabase Data API roles.
ALTER TABLE public."CareTemplate"
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."CareTemplate"
  NO FORCE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES
  ON TABLE public."CareTemplate"
  FROM PUBLIC, anon, authenticated;
