-- Run only when initializing a NEW disposable cluster (Compose handles this).
CREATE ROLE bum_stage2_test LOGIN PASSWORD 'synthetic-test-only';
CREATE DATABASE bum_stage2_test OWNER bum_stage2_test;
\connect bum_stage2_test
SET ROLE bum_stage2_test;
CREATE SCHEMA bum_test_safety;
CREATE TABLE bum_test_safety.marker (purpose text PRIMARY KEY);
INSERT INTO bum_test_safety.marker VALUES ('BUM disposable tests only');
RESET ROLE;

\connect postgres
CREATE ROLE bum_stage2_demo LOGIN PASSWORD 'synthetic-demo-only';
CREATE DATABASE bum_stage2_demo OWNER bum_stage2_demo;
\connect bum_stage2_demo
SET ROLE bum_stage2_demo;
CREATE SCHEMA bum_demo_safety;
CREATE TABLE bum_demo_safety.marker (purpose text PRIMARY KEY);
INSERT INTO bum_demo_safety.marker VALUES ('BUM synthetic Stage 2 demo only');
