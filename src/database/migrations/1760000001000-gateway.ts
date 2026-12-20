import type { MigrationInterface, QueryRunner } from "typeorm";

export class Gateway1760000001000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE teams (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        name text NOT NULL UNIQUE,
        api_key_hash char(64) NOT NULL UNIQUE,
        created_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE TABLE usage_events (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        team_id uuid NOT NULL REFERENCES teams(id),
        provider text NOT NULL,
        model text NOT NULL,
        prompt_tokens integer CHECK (prompt_tokens >= 0),
        completion_tokens integer CHECK (completion_tokens >= 0),
        cost_usd numeric(18, 8) CHECK (cost_usd >= 0),
        latency_ms integer NOT NULL CHECK (latency_ms >= 0),
        status integer NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(
      "CREATE INDEX usage_events_team_time_idx ON usage_events(team_id, created_at)",
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("DROP TABLE usage_events");
    await queryRunner.query("DROP TABLE teams");
  }
}
