package com.suganthan.messageforwarder.data

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.google.gson.Gson
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class MessageStoreTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val databaseName = "history_test.db"
    private val prefsName = "history_migration_test"
    private lateinit var store: MessageStore

    @Before fun setUp() {
        context.deleteDatabase(databaseName)
        context.getSharedPreferences(prefsName, 0).edit().clear().commit()
        store = MessageStore(context, databaseName)
    }

    @After fun tearDown() {
        store.close()
        context.deleteDatabase(databaseName)
        context.getSharedPreferences(prefsName, 0).edit().clear().commit()
    }

    @Test fun historyIsLimitedOrderedAndFilteredBeforePaging() {
        val messages = (1..95).map { index ->
            CapturedMessage(id = "id-$index", sender = "Bank", body = "Alert $index", timestamp = index.toLong(),
                isOtp = index % 5 == 0, status = when {
                    index % 5 == 0 -> MessageStatus.FILTERED_OTP
                    index % 2 == 0 -> MessageStatus.FORWARDED_EMAIL_SUCCESS
                    else -> MessageStatus.CAPTURED_READY_FOR_EMAIL
                })
        }
        store.insert(messages)
        val first = store.page(false, null, 30)
        val more = store.page(false, null, 60)
        assertEquals(76, store.count(false))
        assertEquals(19, store.count(true))
        assertEquals(30, first.size)
        assertEquals(60, more.size)
        assertEquals(first.map { it.id }, more.take(30).map { it.id })
        assertTrue(first.zipWithNext().all { (a, b) -> a.timestamp > b.timestamp })
        assertTrue(first.none { it.isOtp })
        val delivered = store.page(false, MessageStatus.FORWARDED_EMAIL_SUCCESS, 30)
        assertEquals(30, delivered.size)
        assertTrue(delivered.all { it.status == MessageStatus.FORWARDED_EMAIL_SUCCESS })
        assertEquals(38, store.count(false, MessageStatus.FORWARDED_EMAIL_SUCCESS))
    }

    @Test fun migrationSurvivesReopenAndKeepsDeliveryMetadata() {
        val original = CapturedMessage(sender = "Bank", body = "Account alert", timestamp = 12345,
            status = MessageStatus.FORWARDED_EMAIL_SUCCESS, forwardedEmailId = 42, forwardedTimestamp = 23456)
        val prefs = context.getSharedPreferences(prefsName, 0)
        prefs.edit().putString("persisted_messages", Gson().toJson(listOf(original))).commit()
        store.migrateLegacy(prefs)
        assertFalse(prefs.contains("persisted_messages"))
        store.close()
        store = MessageStore(context, databaseName)
        assertEquals(original, store.find(original.id))
        assertEquals(1, store.count(false))
        assertTrue(store.contains("BANK", original.body, original.timestamp + 100))
        assertFalse(store.contains("Bank", original.body, original.timestamp + 86_400_000L))
    }

    @Test fun migrationUsesLatestLegacyHistoryAfterAnAppRollback() {
        val old = CapturedMessage(id = "same-id", sender = "Bank", body = "Alert")
        val deleted = CapturedMessage(sender = "Bank", body = "Previously cleared")
        store.insert(listOf(old, deleted))
        val updated = old.copy(status = MessageStatus.FORWARDED_EMAIL_SUCCESS, forwardedEmailId = 123)
        val prefs = context.getSharedPreferences(prefsName, 0)
        prefs.edit().putString("persisted_messages", Gson().toJson(listOf(updated))).commit()
        store.migrateLegacy(prefs)
        assertEquals(updated, store.find(old.id))
        assertNull(store.find(deleted.id))
        assertEquals(1, store.count(false))
    }

    @Test fun clearingDuringDeliveryDoesNotRestoreMessages() {
        val message = CapturedMessage(sender = "Bank", body = "A transaction")
        store.insert(listOf(message))
        store.clear()
        store.update(message.copy(status = MessageStatus.FORWARDED_EMAIL_SUCCESS))
        assertNull(store.find(message.id))
        assertEquals(0, store.count(false))
    }

    @Test fun migrationIsIdempotentAndRetentionKeepsNewestThousand() {
        val messages = (1..1050).map { CapturedMessage(id = "id-$it", sender = "Bank", body = "Alert", timestamp = it.toLong()) }
        store.insert(messages)
        store.insert(messages)
        assertEquals(1000, store.count(false))
        assertNull(store.find("id-1"))
        assertNotNull(store.find("id-1050"))
        assertEquals("id-1050", store.page(false, null, 1).single().id)
    }

    @Test fun pruneOlderThanDeletesExpiredMessages() {
        val now = System.currentTimeMillis()
        val old = CapturedMessage(id = "old", sender = "Bank", body = "Old alert", timestamp = now - 8L * 86_400_000L)
        val fresh = CapturedMessage(id = "fresh", sender = "Bank", body = "Fresh alert", timestamp = now - 1_000L)
        store.insert(listOf(old, fresh))
        val deleted = store.pruneOlderThan(now - 7L * 86_400_000L)
        assertEquals(1, deleted)
        assertNull(store.find("old"))
        assertNotNull(store.find("fresh"))
    }
}
