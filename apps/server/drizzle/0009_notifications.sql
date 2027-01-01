CREATE TYPE "public"."channel_kind" AS ENUM('ntfy');--> statement-breakpoint
CREATE TABLE "notification_channels" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"kind" "channel_kind" NOT NULL,
	"name" text NOT NULL,
	"enabled" boolean NOT NULL,
	"time_zone" text NOT NULL,
	"rules" jsonb NOT NULL,
	"settings" jsonb NOT NULL,
	"secret" text DEFAULT '' NOT NULL,
	"last_success_at" timestamp with time zone,
	"last_error_at" timestamp with time zone,
	"last_error" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"message" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification_problems" (
	"workspace_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"thing_id" uuid NOT NULL,
	"status" "status" NOT NULL,
	"since" timestamp with time zone NOT NULL,
	CONSTRAINT "notification_problems_channel_id_thing_id_pk" PRIMARY KEY("channel_id","thing_id")
);
--> statement-breakpoint
ALTER TABLE "thing_statuses" ADD COLUMN "since" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_channels" ADD CONSTRAINT "notification_channels_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_messages" ADD CONSTRAINT "notification_messages_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_messages" ADD CONSTRAINT "notification_messages_channel_id_notification_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."notification_channels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_problems" ADD CONSTRAINT "notification_problems_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_problems" ADD CONSTRAINT "notification_problems_channel_id_notification_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."notification_channels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notification_channels_workspace_id_index" ON "notification_channels" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "notification_messages_channel_id_created_at_index" ON "notification_messages" USING btree ("channel_id","created_at");--> statement-breakpoint
CREATE INDEX "notification_messages_workspace_id_index" ON "notification_messages" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "notification_problems_workspace_id_index" ON "notification_problems" USING btree ("workspace_id");--> statement-breakpoint
-- What has a status had it since its last change, not since this migration.
UPDATE "thing_statuses" SET "since" = "latest"."at"
FROM (SELECT "thing_id", max("at") AS "at" FROM "status_events" GROUP BY "thing_id") AS "latest"
WHERE "thing_statuses"."thing_id" = "latest"."thing_id";
