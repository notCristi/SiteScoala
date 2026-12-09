ALTER TABLE `announcements` ADD `category` text DEFAULT 'administrativ' NOT NULL;--> statement-breakpoint
CREATE INDEX `ann_cat_idx` ON `announcements` (`status`,`category`,`published_at`);