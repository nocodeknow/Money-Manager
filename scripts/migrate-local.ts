import { openLocalDatabase } from "./local-database";
const { db } = await openLocalDatabase();
db.close();
console.log("SQLite migrations applied.");
