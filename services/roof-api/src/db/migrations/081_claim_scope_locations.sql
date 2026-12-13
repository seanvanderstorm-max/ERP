ALTER TABLE roof_ops.supplement_worksheet_line DROP CONSTRAINT supplement_worksheet_line_code_check,
  ADD CONSTRAINT supplement_worksheet_line_code_check CHECK (
    code ~ '^[A-Z0-9][A-Z0-9._-]{0,39}$' OR (
      code ~ '^[A-Z0-9][A-Z0-9._-]{0,39}@([0-9a-f]{2})+$' AND length(split_part(code,'@',2))<=640
    )
  );
