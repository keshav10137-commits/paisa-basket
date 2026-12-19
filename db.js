import postgres from "postgres";

const connectionString = process.env.DATABASE_URL;
const sql = connectionString
  ? postgres(connectionString, { prepare: false, ssl: "require" })
  : null;

export default sql;
