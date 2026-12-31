ALTER TABLE "arrangements" ADD COLUMN "personal_only" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "audio_uploads" ADD COLUMN "import_provider" text;--> statement-breakpoint
ALTER TABLE "audio_uploads" ADD COLUMN "import_source_id" text;--> statement-breakpoint
ALTER TABLE "arrangements" ADD CONSTRAINT "arrangements_personal_only" CHECK (not "arrangements"."personal_only" or "arrangements"."visibility" = 'private');--> statement-breakpoint
ALTER TABLE "audio_uploads" ADD CONSTRAINT "audio_uploads_import" CHECK (("audio_uploads"."import_provider" is null and "audio_uploads"."import_source_id" is null) or ("audio_uploads"."import_provider" is not null and "audio_uploads"."import_source_id" is not null and "audio_uploads"."import_provider" = 'youtube' and "audio_uploads"."import_source_id" ~ '^[A-Za-z0-9_-]{11}$'));--> statement-breakpoint

-- Same guard as 0007, also covering where an import came from.
CREATE OR REPLACE FUNCTION chordflow_audio_upload_guard() RETURNS trigger AS $$
BEGIN
  IF (NEW."id", NEW."source_id", NEW."owner_user_id", NEW."title", NEW."artist", NEW."format",
      NEW."size_bytes", NEW."sha256", NEW."storage_path", NEW."declaration_id", NEW."created_at",
      NEW."import_provider", NEW."import_source_id")
     IS DISTINCT FROM
     (OLD."id", OLD."source_id", OLD."owner_user_id", OLD."title", OLD."artist", OLD."format",
      OLD."size_bytes", OLD."sha256", OLD."storage_path", OLD."declaration_id", OLD."created_at",
      OLD."import_provider", OLD."import_source_id") THEN
    RAISE EXCEPTION 'AUDIO_UPLOAD_IMMUTABLE: upload identity and file cannot change'
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."status" <> 'active'
     AND (NEW."status", NEW."ended_at") IS DISTINCT FROM (OLD."status", OLD."ended_at") THEN
    RAISE EXCEPTION 'AUDIO_UPLOAD_ENDED: a withdrawn or expired upload cannot change status'
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."file_deleted_at" IS NOT NULL
     AND NEW."file_deleted_at" IS DISTINCT FROM OLD."file_deleted_at" THEN
    RAISE EXCEPTION 'AUDIO_UPLOAD_FILE_DELETED: the file deletion time cannot change'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."file_deleted_at" IS NOT NULL AND NEW."status" = 'active' THEN
    RAISE EXCEPTION 'AUDIO_UPLOAD_ACTIVE: an active upload must keep its file'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
