package com.suganthan.messageforwarder.data

import android.content.ContentValues
import android.content.Context
import android.content.SharedPreferences
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import com.google.gson.Gson
import com.google.gson.reflect.TypeToken

/** Indexed history. Database work runs off the main thread. */
internal class MessageStore(context: Context, name: String = "message_history.db") :
    SQLiteOpenHelper(context, name, null, 1) {
    private val gson = Gson()
    private val messageAdapter = gson.getAdapter(CapturedMessage::class.java)

    init {
        setWriteAheadLoggingEnabled(true)
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("""CREATE TABLE messages (
            id TEXT PRIMARY KEY, timestamp INTEGER NOT NULL, is_otp INTEGER NOT NULL,
            status TEXT NOT NULL, sender TEXT NOT NULL COLLATE NOCASE,
            body TEXT NOT NULL, payload TEXT NOT NULL)""")
        db.execSQL("CREATE INDEX history_page ON messages(is_otp, timestamp DESC, id DESC)")
        db.execSQL("CREATE INDEX history_status ON messages(is_otp, status, timestamp DESC, id DESC)")
        db.execSQL("CREATE INDEX history_duplicate ON messages(sender, timestamp)")
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit

    fun migrateLegacy(prefs: SharedPreferences) {
        val json = prefs.getString("persisted_messages", null) ?: return
        val type = object : TypeToken<List<CapturedMessage>>() {}.type
        val messages: List<CapturedMessage> = gson.fromJson(json, type) ?: emptyList()
        // A previous installation may have left a database behind. The legacy app's
        // saved history is authoritative, including deletions and newer delivery results.
        val db = writableDatabase
        db.beginTransaction()
        try {
            db.delete("messages", null, null)
            insertRows(db, messages)
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
        // Only remove the legacy copy after the database transaction has committed.
        prefs.edit().remove("persisted_messages").commit()
    }

    fun insert(messages: List<CapturedMessage>) {
        val db = writableDatabase
        db.beginTransaction()
        try {
            insertRows(db, messages)
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    private fun insertRows(db: SQLiteDatabase, messages: List<CapturedMessage>) {
        messages.forEach { db.insertWithOnConflict("messages", null, values(it), SQLiteDatabase.CONFLICT_IGNORE) }
        db.execSQL("DELETE FROM messages WHERE id NOT IN (SELECT id FROM messages ORDER BY timestamp DESC, id DESC LIMIT 1000)")
    }

    private fun values(message: CapturedMessage) = ContentValues().apply {
        put("id", message.id)
        put("timestamp", message.timestamp)
        put("is_otp", if (message.isOtp) 1 else 0)
        put("status", message.status.name)
        put("sender", message.sender)
        put("body", message.body)
        put("payload", messageAdapter.toJson(message))
    }

    fun update(message: CapturedMessage) {
        // UPDATE cannot resurrect a message cleared while a delivery was in flight.
        writableDatabase.update("messages", values(message), "id = ?", arrayOf(message.id))
    }

    fun find(id: String): CapturedMessage? = readableDatabase.query(
        "messages", arrayOf("payload"), "id = ?", arrayOf(id), null, null, null
    ).use { if (it.moveToFirst()) messageAdapter.fromJson(it.getString(0)) else null }

    fun contains(sender: String, body: String, timestamp: Long): Boolean = readableDatabase.rawQuery(
        "SELECT 1 FROM messages WHERE sender = ? AND body = ? AND timestamp > ? AND timestamp < ? LIMIT 1",
        arrayOf(sender, body, (timestamp - 86_400_000L).toString(), (timestamp + 86_400_000L).toString())
    ).use { it.moveToFirst() }

    fun page(otp: Boolean, status: MessageStatus?, limit: Int): List<CapturedMessage> {
        val selection = "is_otp = ?" + if (status != null) " AND status = ?" else ""
        val args = mutableListOf(if (otp) "1" else "0").apply { status?.let { add(it.name) } }
        return readableDatabase.query("messages", arrayOf("payload"), selection, args.toTypedArray(),
            null, null, "timestamp DESC, id DESC", limit.coerceIn(1, 1000).toString()).use { cursor ->
            buildList { while (cursor.moveToNext()) add(messageAdapter.fromJson(cursor.getString(0))) }
        }
    }

    fun count(otp: Boolean, status: MessageStatus? = null): Int {
        val selection = "is_otp = ?" + if (status != null) " AND status = ?" else ""
        val args = mutableListOf(if (otp) "1" else "0").apply { status?.let { add(it.name) } }
        return readableDatabase.rawQuery("SELECT COUNT(*) FROM messages WHERE $selection", args.toTypedArray())
            .use { it.moveToFirst(); it.getInt(0) }
    }

    fun counts(): MessageCounts {
        var captured = 0
        var filtered = 0
        var forwarded = 0
        var failed = 0
        readableDatabase.rawQuery(
            "SELECT is_otp, status, COUNT(*) FROM messages GROUP BY is_otp, status",
            null
        ).use { cursor ->
            while (cursor.moveToNext()) {
                val isOtp = cursor.getInt(0) == 1
                val status = cursor.getString(1)
                val count = cursor.getInt(2)
                if (isOtp) {
                    filtered += count
                } else {
                    captured += count
                    when (status) {
                        MessageStatus.FORWARDED_EMAIL_SUCCESS.name -> forwarded += count
                        MessageStatus.FORWARD_EMAIL_FAILED.name -> failed += count
                    }
                }
            }
        }
        return MessageCounts(captured = captured, filtered = filtered, forwarded = forwarded, failed = failed)
    }

    fun recentTimestampsByKey(sinceTimestamp: Long): Map<String, List<Long>> {
        val map = HashMap<String, MutableList<Long>>()
        readableDatabase.rawQuery(
            "SELECT sender, body, timestamp FROM messages WHERE timestamp >= ?",
            arrayOf(sinceTimestamp.toString())
        ).use { cursor ->
            while (cursor.moveToNext()) {
                val key = "${cursor.getString(0).lowercase()}\u0000${cursor.getString(1)}"
                map.getOrPut(key) { mutableListOf() }.add(cursor.getLong(2))
            }
        }
        return map
    }

    fun pruneOlderThan(cutoffTimestamp: Long): Int =
        writableDatabase.delete("messages", "timestamp < ?", arrayOf(cutoffTimestamp.toString()))

    fun pending(): List<CapturedMessage> = readableDatabase.rawQuery(
        "SELECT payload FROM messages WHERE is_otp = 0 AND status != ? ORDER BY timestamp DESC, id DESC",
        arrayOf(MessageStatus.FORWARDED_EMAIL_SUCCESS.name)
    ).use { cursor -> buildList { while (cursor.moveToNext()) add(messageAdapter.fromJson(cursor.getString(0))) } }

    fun clear() { writableDatabase.delete("messages", null, null) }
}

data class MessageCounts(
    val captured: Int = 0,
    val filtered: Int = 0,
    val forwarded: Int = 0,
    val failed: Int = 0
)

data class MessageHistoryState(
    val messages: List<CapturedMessage> = emptyList(),
    val total: Int = 0,
    val isLoading: Boolean = false,
    val error: String? = null
) {
    val hasMore: Boolean get() = messages.size < total
}
