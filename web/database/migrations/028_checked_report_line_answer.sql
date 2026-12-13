-- Apply before the matching app build. During rollout, an older server can
-- still edit untouched cards. The condition belongs in the UPDATE so it is
-- checked again after any concurrent writer has released the row lock.
CREATE OR REPLACE FUNCTION public.set_report_line_answer(
  p_report_id UUID,
  p_user_id UUID,
  p_fix_index TEXT,
  p_entry JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  merged JSONB;
BEGIN
  UPDATE public.reports
  SET line_answers =
    (CASE WHEN jsonb_typeof(line_answers) = 'object' THEN line_answers ELSE '{}'::jsonb END)
    || jsonb_build_object(p_fix_index, p_entry)
  WHERE id = p_report_id AND user_id = p_user_id
    AND (line_answers -> p_fix_index -> 'checked') IS DISTINCT FROM 'true'::jsonb
  RETURNING line_answers INTO merged;
  RETURN merged;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_report_line_answer_if_current(
  p_report_id UUID,
  p_user_id UUID,
  p_fix_index TEXT,
  p_entry JSONB,
  p_previous TEXT,
  p_operation UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  saved JSONB;
  previous_entry JSONB;
  next_entry JSONB;
  stamp TEXT;
BEGIN
  SELECT CASE WHEN jsonb_typeof(line_answers) = 'object' THEN line_answers ELSE '{}'::jsonb END INTO saved
  FROM public.reports
  WHERE id = p_report_id AND user_id = p_user_id
  FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;

  IF p_operation IS NULL THEN RETURN jsonb_build_object('conflict', true); END IF;
  previous_entry := NULLIF(saved -> p_fix_index, 'null'::jsonb);
  -- A clear retains only the revision and operation metadata. An earlier
  -- request that saw an empty card can never restore the erased answer.
  next_entry := jsonb_build_object('checked', true, 'operation', p_operation) ||
    CASE WHEN p_entry IS NULL OR p_entry = 'null'::jsonb
      THEN jsonb_build_object('cleared', true)
      ELSE p_entry - 'updated_at' - 'checked' - 'operation' - 'cleared'
    END;

  -- A lost response may be retried only for the last accepted operation,
  -- with identical content. Matching words from a different tab are not proof.
  IF previous_entry -> 'checked' = 'true'::jsonb AND previous_entry ->> 'operation' = p_operation::text THEN
    IF (previous_entry - 'updated_at') = next_entry THEN
      RETURN jsonb_build_object('answers', saved);
    END IF;
    RETURN jsonb_build_object('conflict', true);
  END IF;
  IF previous_entry IS NOT NULL THEN
    stamp := COALESCE(previous_entry ->> 'updated_at', '1970-01-01T00:00:00.000Z');
  END IF;
  IF stamp IS DISTINCT FROM p_previous THEN
    RETURN jsonb_build_object('conflict', true);
  END IF;

  -- Advance even on a repeated clear or an intentional revert. The prior
  -- stamp wins over a backwards wall clock or a same-microsecond edit.
  stamp := to_char(
    GREATEST(clock_timestamp(), stamp::timestamptz + interval '1 microsecond') AT TIME ZONE 'UTC',
    'YYYY-MM-DD"T"HH24:MI:SS.US"Z"');
  next_entry := next_entry || jsonb_build_object('updated_at', stamp);
  UPDATE public.reports
  SET line_answers = saved || jsonb_build_object(p_fix_index, next_entry)
  WHERE id = p_report_id AND user_id = p_user_id
  RETURNING line_answers INTO saved;
  RETURN jsonb_build_object('answers', saved);
END;
$$;

REVOKE ALL ON FUNCTION public.set_report_line_answer_if_current(UUID, UUID, TEXT, JSONB, TEXT, UUID)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_report_line_answer_if_current(UUID, UUID, TEXT, JSONB, TEXT, UUID)
  TO service_role;
