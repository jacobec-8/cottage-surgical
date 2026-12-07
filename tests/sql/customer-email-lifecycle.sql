\set ON_ERROR_STOP on
-- Run after customer-email-access.sql in the disposable database only.
-- Staff-made rentals also get the rental agreement email (159); the counts below are about the order emails.
INSERT INTO equipment_items(id,name,is_serialized,business_id,pickup_rental_price,delivery_rental_price,is_purchasable) VALUES
 ('40000000-0000-0000-0000-000000000001','Chair <safe> & lift',true,'90000000-0000-0000-0000-000000000001',140,140,false);
INSERT INTO equipment_units(id,item_id,asset_tag,status,location_id) VALUES
 ('50000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','EMAIL-UNIT','reserved','10000000-0000-0000-0000-000000000001');
BEGIN;
INSERT INTO rental_orders(id,customer_id,location_id,status,source) VALUES
 ('30000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','open','staff');
SELECT test_assert(NOT EXISTS(SELECT 1 FROM customer_email_outbox WHERE order_id='30000000-0000-0000-0000-000000000003' AND event_key NOT LIKE 'rental_agreement%'),'no premature staff email');
INSERT INTO rental_line_items(order_id,equipment_item_id,equipment_unit_id,line_type,quantity,monthly_rate) VALUES
 ('30000000-0000-0000-0000-000000000003','40000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000001','rental',1,140);
UPDATE rental_orders SET monthly_rate=140 WHERE id='30000000-0000-0000-0000-000000000003';
COMMIT;
SELECT test_assert((SELECT count(*)=1 AND bool_and(text_body LIKE '%Chair <safe> & lift x 1%' AND text_body LIKE '%$140.00%' AND text_body NOT LIKE '%being prepared%' AND html_body LIKE '%Chair &lt;safe&gt; &amp; lift%' AND text_body LIKE '%equipment is reserved%') FROM customer_email_outbox WHERE order_id='30000000-0000-0000-0000-000000000003' AND event_key NOT LIKE 'rental_agreement%'),'committed confirmation has complete final equipment, rate and escaped HTML');
BEGIN;
INSERT INTO rental_orders(id,customer_id,location_id,status,source) VALUES
 ('30000000-0000-0000-0000-000000000004','20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','scheduled','staff');
INSERT INTO rental_line_items(order_id,equipment_item_id,line_type,quantity,monthly_rate,is_active) VALUES
 ('30000000-0000-0000-0000-000000000004','40000000-0000-0000-0000-000000000001','rental',2,125,false);
UPDATE rental_orders SET monthly_rate=250 WHERE id='30000000-0000-0000-0000-000000000004';
COMMIT;
SELECT test_assert((SELECT count(*)=1 AND bool_and(text_body LIKE '%x 2%' AND text_body LIKE '%$250.00%' AND text_body LIKE '%completing equipment allocation%' AND text_body NOT LIKE '%equipment is reserved%') FROM customer_email_outbox WHERE order_id='30000000-0000-0000-0000-000000000004' AND event_key NOT LIKE 'rental_agreement%'),'scheduled unallocated staff order gets truthful confirmation');
BEGIN;
INSERT INTO rental_orders(id,customer_id,location_id,status,source) VALUES
 ('30000000-0000-0000-0000-000000000005','20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','open','staff');
ROLLBACK;
SELECT test_assert(NOT EXISTS(SELECT 1 FROM customer_email_outbox WHERE order_id='30000000-0000-0000-0000-000000000005' AND event_key NOT LIKE 'rental_agreement%'),'rollback sends no confirmation');
-- Storefront initial receipt refresh remains intact.
INSERT INTO rental_line_items(order_id,equipment_item_id,line_type,quantity) VALUES
 ('30000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','rental',3);
SELECT test_assert((SELECT text_body LIKE '%Chair <safe> & lift x 3%' FROM customer_email_outbox WHERE order_id='30000000-0000-0000-0000-000000000001' AND event_key NOT LIKE 'rental_agreement%'),'storefront details refresh preserved');
-- Corrected appointments, no-op saves, and correction back to original address.
INSERT INTO deliveries(id,order_id,leg_type,status,scheduled_date,address_line1,location_id) VALUES
 ('60000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000003','pickup','scheduled',current_date+3,'Old address','10000000-0000-0000-0000-000000000001');
UPDATE customer_email_outbox SET status='sent' WHERE event_key LIKE 'pickup_60000000%';
UPDATE deliveries SET address_line1='Correct address' WHERE id='60000000-0000-0000-0000-000000000001';
SELECT test_assert((SELECT count(*)=2 FROM customer_email_outbox WHERE event_key LIKE 'pickup_60000000%'),'address-only change queues correction');
SELECT test_assert(EXISTS(SELECT 1 FROM customer_email_outbox WHERE event_key LIKE 'pickup_60000000%' AND status='pending' AND text_body LIKE '%Location: Correct address%'),'corrected stop address in message');
UPDATE deliveries SET address_line1='Correct address' WHERE id='60000000-0000-0000-0000-000000000001';
SELECT test_assert((SELECT count(*)=2 FROM customer_email_outbox WHERE event_key LIKE 'pickup_60000000%'),'same-address save does not repeat');
UPDATE deliveries SET address_line1='Old address' WHERE id='60000000-0000-0000-0000-000000000001';
SELECT test_assert((SELECT count(*)=3 FROM customer_email_outbox WHERE event_key LIKE 'pickup_60000000%'),'correction back to old address still notifies');
UPDATE deliveries SET status='en_route' WHERE id='60000000-0000-0000-0000-000000000001';
SELECT test_assert((SELECT count(*)=3 FROM customer_email_outbox WHERE event_key LIKE 'pickup_60000000%scheduled%'),'status-only en-route update does not repeat scheduling');
UPDATE deliveries SET status='completed',address_line1='Do not notify completed' WHERE id='60000000-0000-0000-0000-000000000001';
SELECT test_assert((SELECT count(*)=3 FROM customer_email_outbox WHERE event_key LIKE 'pickup_60000000%scheduled%'),'completed stop sends no correction');
-- Receipt is part of the accepted payment transaction; expected_due rejects replay.
UPDATE rental_orders SET status='overdue',payment_preference='online' WHERE id='30000000-0000-0000-0000-000000000003';
INSERT INTO recurring_charges(id,order_id,customer_id,amount,status,next_due_date) VALUES
 ('70000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000001',140,'overdue',current_date),
 ('70000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002',125,'current',current_date);
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',false);
SET ROLE authenticated;
SELECT test_assert(record_rental_payment('70000000-0000-0000-0000-000000000001',current_date,current_date)->>'reason'='forbidden','foreign payment denied');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',false);
SET ROLE authenticated;
SELECT test_assert(record_rental_payment('70000000-0000-0000-0000-000000000001',current_date,current_date)->>'reason'='forbidden','driver payment denied');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
SET ROLE authenticated;
SELECT test_assert(record_rental_payment('70000000-0000-0000-0000-000000000001',current_date+1,current_date)->>'reason'='future_date','future payment denied');
SELECT test_assert((record_rental_payment('70000000-0000-0000-0000-000000000001',current_date,current_date)->>'ok')::boolean,'payment accepted');
SELECT test_assert(record_rental_payment('70000000-0000-0000-0000-000000000001',current_date,current_date)->>'reason'='already_recorded','same due period replay denied');
SELECT test_assert((SELECT count(*)=1 AND bool_and(amount=140 AND paid_on=current_date AND previous_due_date=current_date AND next_due_date=(current_date+interval '1 month')::date AND payment_method='offline') FROM rental_payment_receipts),'receipt snapshots exact payment');
SELECT test_assert((SELECT count(*)=1 AND bool_and(text_body LIKE '%Amount paid: $140.00%' AND text_body LIKE '%Paid on:%' AND text_body LIKE '%Next payment due:%' AND text_body LIKE '%Offline payment recorded%' AND text_body NOT LIKE '%First month paid online%') FROM customer_email_outbox WHERE event_key LIKE 'rental_payment_%'),'exactly one honest manual-payment email');
DO $$ BEGIN
 BEGIN UPDATE rental_payment_receipts SET amount=1; RAISE EXCEPTION 'receipt unexpectedly editable'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT test_assert((record_rental_payment('70000000-0000-0000-0000-000000000001',current_date,(current_date+interval '1 month')::date)->>'ok')::boolean,'explicit next payment accepted');
SELECT test_assert((SELECT count(*)=2 FROM rental_payment_receipts),'distinct accepted payments have distinct receipts');
RESET ROLE;
SELECT test_assert((SELECT status='active' AND payment_status='paid' FROM rental_orders WHERE id='30000000-0000-0000-0000-000000000003'),'payment preserves overdue-to-active transition');
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',false);
SET ROLE authenticated;
SELECT test_assert((SELECT count(*)=0 FROM rental_payment_receipts),'foreign store cannot read receipt journal');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',false);
UPDATE recurring_charges SET status='paused' WHERE id='70000000-0000-0000-0000-000000000001';
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
SELECT test_assert(record_rental_payment('70000000-0000-0000-0000-000000000001')->>'reason'='not_started','paused charge still refused');
SELECT set_config('request.jwt.claim.sub','',false);
UPDATE recurring_charges SET status='ended' WHERE id='70000000-0000-0000-0000-000000000001';
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
SELECT test_assert(record_rental_payment('70000000-0000-0000-0000-000000000001')->>'reason'='ended','ended charge still refused');
SELECT set_config('request.jwt.claim.sub','',false);
SELECT 'customer email lifecycle assertions passed' AS result;
-- Another business's customers see that business's name and phone, never Cottage's (083).
INSERT INTO businesses(id,name,slug) VALUES ('70000000-0000-0000-0000-000000000001','Harbor Medical','harbor-medical');
-- A store may only sell its own products (100), so Harbor gets a product of its own.
INSERT INTO equipment_items(id,name,is_serialized,business_id,pickup_rental_price,delivery_rental_price,is_purchasable) VALUES
 ('40000000-0000-0000-0000-000000000070','Harbor chair',true,'70000000-0000-0000-0000-000000000001',90,90,false);
INSERT INTO pharmacy_settings(business_id,display_name,phone) VALUES ('70000000-0000-0000-0000-000000000001','Harbor <Medical>','555-0100');
-- Branding is per location now: the display name on the location wins over the business name.
INSERT INTO pickup_locations(id,name,business_id,slug,address_line1,address_city,address_zip,email_display_name) VALUES ('10000000-0000-0000-0000-000000000070','Harbor North','70000000-0000-0000-0000-000000000001','harbor-north','1 Harbor St','Huntington','11743','Harbor <Medical>');
INSERT INTO customers(id,full_name,email,location_id) VALUES ('20000000-0000-0000-0000-000000000070','Harbor Customer','harbor@example.test','10000000-0000-0000-0000-000000000070');
INSERT INTO rental_orders(id,customer_id,location_id,status,source) VALUES
 ('30000000-0000-0000-0000-000000000070','20000000-0000-0000-0000-000000000070','10000000-0000-0000-0000-000000000070','open','staff');
INSERT INTO rental_line_items(order_id,equipment_item_id,line_type,quantity,monthly_rate) VALUES
 ('30000000-0000-0000-0000-000000000070','40000000-0000-0000-0000-000000000070','rental',1,90);
SELECT test_assert((SELECT bool_and(html_body LIKE '%HARBOR &lt;MEDICAL&gt;%' AND text_body LIKE '%Questions? Call 555-0100.%'
  AND html_body NOT LIKE '%COTTAGE SURGICAL%' AND text_body NOT LIKE '%516-367-9030%') FROM customer_email_outbox
  WHERE order_id='30000000-0000-0000-0000-000000000070'),'other business email uses its own escaped name and phone');
-- Branded template (142): an owner without a logo gets their name on navy, never another owner's logo.
SELECT test_assert((SELECT bool_and(html_body NOT LIKE '%<img%' AND html_body NOT LIKE '%cottage-logo%'
  AND html_body LIKE '%background:#16294d%' AND html_body LIKE '%1 Harbor St, Huntington%'
  AND html_body LIKE '%href="tel:5550100"%' AND text_body LIKE '%-- %Harbor%1 Harbor St, Huntington%') FROM customer_email_outbox
  WHERE order_id='30000000-0000-0000-0000-000000000070'),'no logo: the name on navy, the pharmacy''s address in the footer, tap to call');
UPDATE pharmacy_settings SET logo_url='https://harbor.example/logo.png' WHERE business_id='70000000-0000-0000-0000-000000000001';
SELECT queue_customer_status_email('30000000-0000-0000-0000-000000000070','branding_check','Branding check','Branding check','Logo test');
SELECT test_assert((SELECT html_body LIKE '%<img src="https://harbor.example/logo.png"%' AND html_body LIKE '%HARBOR &lt;MEDICAL&gt;%'
  FROM customer_email_outbox WHERE dedupe_key='order_30000000-0000-0000-0000-000000000070_branding_check'),'with a logo: the owner''s own logo, and the pharmacy''s name under it');
UPDATE pharmacy_settings SET phone='555-0100 ext 4' WHERE business_id='70000000-0000-0000-0000-000000000001';
SELECT queue_customer_status_email('30000000-0000-0000-0000-000000000070','extension_check','Ext check','Ext check','Ext test');
SELECT test_assert((SELECT html_body LIKE '%href="tel:5550100"%' AND html_body LIKE '%555-0100 ext 4%'
  FROM customer_email_outbox WHERE dedupe_key='order_30000000-0000-0000-0000-000000000070_extension_check'),'tap to call dials the number, not the extension');
