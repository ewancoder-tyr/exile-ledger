-- poe.ninja's PoE2 images are full URLs; the CDN host was prefixed to them anyway, which broke every item icon.
UPDATE item SET image_url = substring(image_url FROM length('https://web.poecdn.com/') + 1)
WHERE image_url LIKE 'https://web.poecdn.com/http%';
