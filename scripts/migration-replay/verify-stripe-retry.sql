-- Synthetic database rehearsal. Never send an event to Stripe or use a customer identity.
-- The first attempt grants access but fails before recording completion.
DO $rehearsal$
DECLARE
  buyer uuid := gen_random_uuid();
  checkout text := 'cs_test_drill_' || buyer;
  payment text := 'pi_test_drill_' || buyer;
  event_key text := 'evt_drill_' || buyer;
  original uuid := gen_random_uuid();
  retry uuid := gen_random_uuid();
  claim jsonb;
  grant_result jsonb;
  pass_record uuid;
  attempt integer;
BEGIN
  INSERT INTO auth.users(id, email) VALUES (buyer, buyer || '@example.invalid');
  claim := public.claim_stripe_event(event_key, 'checkout.session.completed', '{}', 'first', original, 300);
  IF claim->>'reason' IS DISTINCT FROM 'new' THEN RAISE EXCEPTION 'First delivery failed'; END IF;
  grant_result := public.fulfill_checkout_pass(buyer, checkout, '30d', 5, now(), now() + interval '90 days',
      'price_drill', NULL, payment, 'cus_drill_' || buyer);
  IF grant_result->>'outcome' IS DISTINCT FROM 'created' THEN RAISE EXCEPTION 'First grant failed'; END IF;
  pass_record := (grant_result#>>'{pass,id}')::uuid;
  IF public.fail_stripe_event(event_key, original, 'Synthetic transient failure') IS NOT TRUE THEN
    RAISE EXCEPTION 'Could not record the transient failure';
  END IF;
  claim := public.claim_stripe_event(event_key, 'checkout.session.completed', '{}', 'retry', retry, 300);
  IF claim->>'reason' IS DISTINCT FROM 'retry' OR public.complete_stripe_event(event_key, original) IS NOT FALSE THEN
    RAISE EXCEPTION 'Retry did not take over the failed delivery';
  END IF;
  grant_result := public.fulfill_checkout_pass(buyer, checkout, '30d', 5, now(), now() + interval '90 days',
      'price_drill', NULL, payment, 'cus_drill_' || buyer);
  IF grant_result->>'outcome' IS DISTINCT FROM 'existing' OR (grant_result#>>'{pass,id}')::uuid IS DISTINCT FROM pass_record
     OR public.complete_stripe_event(event_key, retry) IS NOT TRUE THEN
    RAISE EXCEPTION 'Retry failed to reuse the original pass';
  END IF;
  FOR attempt IN 1..3 LOOP
    claim := public.claim_stripe_event(event_key, 'checkout.session.completed', '{}', 'duplicate', gen_random_uuid(), 300);
    IF claim IS DISTINCT FROM '{"claimed":false,"reason":"completed"}'::jsonb THEN
      RAISE EXCEPTION 'Completed delivery could be reclaimed';
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM public.passes WHERE user_id=buyer) <> 1 OR
     NOT EXISTS (SELECT 1 FROM public.passes WHERE id=pass_record AND uses_remaining=5 AND expires_at-purchased_at=interval '90 days') OR
     NOT EXISTS (SELECT 1 FROM public.stripe_events WHERE event_id=event_key AND attempts=2 AND status='completed') THEN
    RAISE EXCEPTION 'Retry changed the grant or event count';
  END IF;
  PERFORM public.revoke_checkout_entitlements(ARRAY[checkout], payment, NULL, 'refund');
  grant_result := public.fulfill_checkout_pass(buyer, checkout, '30d', 5, now(), now() + interval '90 days',
      'price_drill', NULL, payment, 'cus_drill_' || buyer);
  IF grant_result->>'outcome' IS DISTINCT FROM 'blocked' OR
     NOT EXISTS (SELECT 1 FROM public.passes WHERE id=pass_record AND revoked_at IS NOT NULL AND uses_remaining=0) THEN
    RAISE EXCEPTION 'A late grant restored a refund';
  END IF;

  -- Roll back the successful drill as well. Other exceptions must reach the caller.
  RAISE EXCEPTION USING ERRCODE='Z2301', MESSAGE='Undo RIYP rehearsal rows';
EXCEPTION WHEN SQLSTATE 'Z2301' THEN
  IF EXISTS (SELECT 1 FROM auth.users WHERE id=buyer)
     OR EXISTS (SELECT 1 FROM public.stripe_events WHERE event_id=event_key)
     OR EXISTS (SELECT 1 FROM public.passes WHERE user_id=buyer)
     OR EXISTS (SELECT 1 FROM public.billing_entitlement_blocks WHERE checkout_session_id=checkout) THEN
    RAISE EXCEPTION 'Rehearsal rollback check failed';
  END IF;
END
$rehearsal$;
