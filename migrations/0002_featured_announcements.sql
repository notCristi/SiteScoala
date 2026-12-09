ALTER TABLE `announcements` ADD `featured` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `announcements` ADD `featured_until` integer;--> statement-breakpoint
CREATE INDEX `ann_feat_idx` ON `announcements` (`featured`,`featured_until`);