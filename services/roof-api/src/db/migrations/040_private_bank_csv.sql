-- Extend the existing private/scanned document store for the bounded P6D CSV source.
-- Existing documents and applied migrations remain unchanged.
ALTER TABLE roof_ops.document_version DROP CONSTRAINT document_version_media_type_check;
ALTER TABLE roof_ops.document_version ADD CONSTRAINT document_version_media_type_check
 CHECK(media_type IN('application/pdf','image/png','image/jpeg','text/csv'));
ALTER TABLE roof_ops.document_version ADD CONSTRAINT document_version_csv_size_check
 CHECK(media_type<>'text/csv' OR byte_length<=1048576);
