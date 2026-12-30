-- The library columns stay: a database made from init.sql has them without this migration.
DROP TABLE IF EXISTS password_resets;
