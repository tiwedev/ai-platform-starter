import type { MigrationInterface, QueryRunner } from "typeorm";

export class EnableVector1760000000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("CREATE EXTENSION IF NOT EXISTS vector");
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("DROP EXTENSION IF EXISTS vector");
  }
}
