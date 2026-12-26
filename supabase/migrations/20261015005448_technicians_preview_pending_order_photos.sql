-- Already applied to production; added here so the repo matches the server.
CREATE POLICY "orders bucket: approved technicians preview pending order photos"
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'orders'
  AND name NOT LIKE 'orders/%'
  AND name NOT LIKE 'chat-%'
  AND name NOT LIKE 'market/%'
  AND EXISTS (
    SELECT 1
    FROM public.technicians t
    WHERE t.user_id = (SELECT auth.uid())
      AND t.verification_status IN ('approved', 'verified')
      AND t.deleted_at IS NULL
      AND COALESCE(t.technician_status, '') NOT IN ('excluded', 'suspended')
  )
  AND EXISTS (
    SELECT 1
    FROM public.orders o
    WHERE o.status = 'pending'
      AND o.technician_id IS NULL
      AND EXISTS (
        SELECT 1
        FROM unnest(COALESCE(o.media_urls, ARRAY[]::text[])) AS u(url)
        WHERE right(u.url, length(storage.objects.name) + 8) = '/orders/' || storage.objects.name
      )
  )
);
