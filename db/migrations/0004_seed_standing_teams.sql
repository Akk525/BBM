-- Custom SQL migration file, put your code below! --
INSERT INTO "team" ("name", "slug") VALUES
  ('Development', 'development'),
  ('Research', 'research'),
  ('Education', 'education'),
  ('Operations / Partnerships', 'operations-partnerships')
ON CONFLICT ("slug") DO NOTHING;
