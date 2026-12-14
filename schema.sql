-- Optional. The app creates this table on startup when MYSQL_HOST is set.
CREATE TABLE IF NOT EXISTS records (
  entity VARCHAR(40) NOT NULL,
  id VARCHAR(48) NOT NULL,
  data LONGTEXT NOT NULL,
  PRIMARY KEY (entity, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
