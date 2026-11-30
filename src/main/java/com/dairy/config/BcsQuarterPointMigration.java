package com.dairy.config;

import org.springframework.boot.CommandLineRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * BCS now has quarter points (2.25, 2.75). The score columns were DECIMAL(2,1), which would round
 * 2.25 to one place, and ddl-auto=update never widens a column, so they are widened here to
 * DECIMAL(3,2). Older servers sharing this database only write whole and half points, which fit
 * both. Checks first; safe on every start.
 */
@Component
public class BcsQuarterPointMigration implements CommandLineRunner {

    private final JdbcTemplate jdbcTemplate;

    public BcsQuarterPointMigration(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    @Override
    public void run(String... args) {
        widen("herds", "bcs");
        widen("herd_events", "score");
    }

    private void widen(String table, String column) {
        try {
            Integer scale = jdbcTemplate.queryForObject(
                    "SELECT NUMERIC_SCALE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() "
                            + "AND TABLE_NAME = ? AND COLUMN_NAME = ?", Integer.class, table, column);
            if (scale != null && scale < 2) {
                jdbcTemplate.execute("ALTER TABLE " + table + " MODIFY " + column + " DECIMAL(3,2) NULL");
                System.out.println(">>> " + table + "." + column + " now holds quarter-point BCS");
            }
        } catch (Exception e) {
            System.out.println(">>> INFO: BCS column widening skipped for " + table + "." + column + ": " + e.getMessage());
        }
    }
}
