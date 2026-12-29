import "dotenv/config";
import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import * as schema from "./schema";

const poolConnection = mysql.createPool({
  uri: process.env.DATABASE_URL,
  charset: "utf8mb4",
  timezone: "Z",
  waitForConnections: true,
  connectionLimit: 10,
  maxIdle: 10, // max idle connections, the default is the same as `connectionLimit`
  idleTimeout: 60000, // idle connections timeout, in milliseconds, the default value 60000
  queueLimit: 0,
  enableKeepAlive: true,
  keepAliveInitialDelay: 0,
});

// Ensure every physical connection in the pool uses UTC so DB defaults
// (CURRENT_TIMESTAMP / now()) match Drizzle's UTC timestamp conversions.
// Use the underlying callback pool because mysql2/promise emits raw PoolConnection instances.
poolConnection.pool.on("connection", (connection) => {
  connection.query("SET time_zone = '+00:00'", (err) => {
    if (err) {
      console.error(
        "❌ Failed to set MySQL session time_zone to UTC:",
        err.message,
      );
    }
  });
});

// Initialise Drizzle
export const db = drizzle(poolConnection, { schema, mode: "default" });

// Test connection
export async function testConnection() {
  try {
    // Using poolConnection.getConnection() ensures we can actually
    // establish a handshake rather than just checking the pool exists.
    const connection = await poolConnection.getConnection();
    await connection.query("SELECT 1");
    connection.release(); // Important to release back to pool

    console.log("✅ Database connected successfully!");
  } catch (error: any) {
    console.error("❌ Database connection failed:", error.message);
  }
}
