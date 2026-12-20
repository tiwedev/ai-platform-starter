import type { MigrationInterface, QueryRunner } from "typeorm";

export class Knowledge1760000002000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE documents (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        path text NOT NULL UNIQUE,
        title text NOT NULL,
        allowed_groups text[] NOT NULL CHECK (cardinality(allowed_groups) > 0)
      )
    `);
    await queryRunner.query(`
      CREATE TABLE chunks (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        content text NOT NULL,
        embedding vector NOT NULL,
        embedding_provider text NOT NULL,
        embedding_model text NOT NULL,
        position integer NOT NULL CHECK (position >= 0),
        UNIQUE (document_id, position)
      )
    `);
    await queryRunner.query(
      "CREATE INDEX documents_allowed_groups_idx ON documents USING gin (allowed_groups)",
    );
    await queryRunner.query(
      "CREATE INDEX chunks_document_id_idx ON chunks (document_id)",
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("DROP TABLE chunks");
    await queryRunner.query("DROP TABLE documents");
  }
}
