ALTER TABLE `documents` ADD `for_students` integer DEFAULT false NOT NULL;--> statement-breakpoint
-- Backfill: the published documents that concern pupils directly (internal rules, pupil statute, transport, scholarships).
UPDATE `documents` SET `for_students` = 1 WHERE `title_ro` IN ('Regulamentul intern 2025–2026', 'OME nr. 5707/2024 și nr. 5726/2024 – Statutul elevului și ROFUIP, în vigoare de la 1 septembrie 2024', 'Ordinul nr. 810/2023 privind facilitățile de transport pentru elevi', 'OMEC nr. 732 privind bursele elevilor');
