package com.suganthan.messageforwarder.data

import androidx.lifecycle.LiveData
import androidx.lifecycle.Observer
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

@RunWith(AndroidJUnit4::class)
class MessageRepositoryTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context = instrumentation.targetContext
    private val databaseName = "repository_history_test.db"
    private val preferencesName = "repository_history_test"
    private lateinit var repository: MessageRepository

    @Before fun setUp() {
        context.deleteDatabase(databaseName)
        context.getSharedPreferences(preferencesName, 0).edit().clear()
            .putBoolean("email_forwarding_enabled", false).commit()
        MessageStore(context, databaseName).use { store ->
            store.insert((1..95).map { index ->
                CapturedMessage(id = "id-$index", sender = "Bank", body = "Alert $index", timestamp = index.toLong(),
                    isOtp = index % 5 == 0, status = when {
                        index % 5 == 0 -> MessageStatus.FILTERED_OTP
                        index % 2 == 0 -> MessageStatus.FORWARDED_EMAIL_SUCCESS
                        else -> MessageStatus.CAPTURED_READY_FOR_EMAIL
                    })
            })
        }
        instrumentation.runOnMainSync {
            repository = MessageRepository(context, preferencesName, databaseName, retentionMs = 0L)
        }
        awaitValue(repository.capturedCount, 76)
    }

    @After fun tearDown() {
        repository.close()
        context.deleteDatabase(databaseName)
        context.getSharedPreferences(preferencesName, 0).edit().clear().commit()
    }

    @Test fun startupOnlyLoadsCountsAndHistoryWaitsForAnExplicitRequest() {
        assertEquals(76, repository.capturedCount.value)
        assertTrue(repository.history.value.messages.isEmpty())
        assertFalse(repository.history.value.isLoading)

        repository.requestHistory(otp = false)
        val first = awaitHistory { !it.isLoading && it.messages.size == 30 }
        assertEquals(76, first.total)
        assertTrue(first.messages.none { it.isOtp })

        repository.loadMoreHistory()
        val next = awaitHistory { !it.isLoading && it.messages.size == 60 }
        assertEquals(first.messages, next.messages.take(30))

        repository.requestHistory(otp = false, status = MessageStatus.FORWARDED_EMAIL_SUCCESS)
        val filtered = awaitHistory { !it.isLoading && it.messages.size == 30 }
        assertEquals(38, filtered.total)
        assertTrue(filtered.messages.all { it.status == MessageStatus.FORWARDED_EMAIL_SUCCESS })
    }

    @Test fun leavingHistoryReleasesBodiesAndOldScreenDisposalCannotCancelNewScreen() {
        val outgoing = repository.requestHistory(otp = false)
        val incoming = repository.requestHistory(otp = true)
        repository.releaseHistory(outgoing)
        val blocked = awaitHistory { !it.isLoading && it.messages.size == 19 }
        assertTrue(blocked.messages.all { it.isOtp })
        repository.releaseHistory(incoming)
        assertTrue(repository.history.value.messages.isEmpty())

        val saved = CountDownLatch(1)
        repository.processDirectCapturedMessages(listOf(CapturedMessage(sender = "Bank", body = "New alert"))) {
            saved.countDown()
        }
        assertTrue("Saving should finish", saved.await(5, TimeUnit.SECONDS))
        awaitValue(repository.capturedCount, 77)
        assertTrue("New SMS must not load history after leaving the tab", repository.history.value.messages.isEmpty())
    }

    private fun awaitHistory(predicate: (MessageHistoryState) -> Boolean): MessageHistoryState = runBlocking {
        withTimeout(5_000) { repository.history.first(predicate) }
    }

    private fun <T> awaitValue(data: LiveData<T>, expected: T) {
        val ready = CountDownLatch(1)
        val observer = Observer<T> { value -> if (value == expected) ready.countDown() }
        instrumentation.runOnMainSync { data.observeForever(observer) }
        try { assertTrue("Expected LiveData value was not published", ready.await(5, TimeUnit.SECONDS)) }
        finally { instrumentation.runOnMainSync { data.removeObserver(observer) } }
    }
}
