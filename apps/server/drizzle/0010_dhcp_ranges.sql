ALTER TABLE "networks" ADD COLUMN "dhcp_ranges" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "dhcp_ranges" text[] DEFAULT '{}' NOT NULL;