package com.suganthan.messageforwarder.data

import java.util.UUID
import java.util.regex.Pattern

data class SenderRule(
    val id: String = UUID.randomUUID().toString(),
    val name: String,
    val patternString: String,
    val isEnabled: Boolean = true
) {
    @Transient
    @Volatile
    private var compiledPattern: Pattern? = null

    private fun getPattern(): Pattern? {
        compiledPattern?.let { return it }
        return try {
            Pattern.compile(patternString, Pattern.CASE_INSENSITIVE).also { compiledPattern = it }
        } catch (e: Exception) {
            null
        }
    }

    fun isValidRegex(): Boolean {
        return try {
            Pattern.compile(patternString)
            true
        } catch (e: Exception) {
            false
        }
    }

    fun matches(sender: String): Boolean {
        if (!isEnabled || patternString.isBlank()) return false
        return getPattern()?.matcher(sender)?.find() == true
    }
}
