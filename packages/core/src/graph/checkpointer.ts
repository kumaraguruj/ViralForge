import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";

/** Durable checkpointer: interrupted gates survive worker restarts. Creates its tables on first use. */
export async function createPostgresCheckpointer(url: string): Promise<PostgresSaver> {
  const saver = PostgresSaver.fromConnString(url);
  await saver.setup();
  return saver;
}
