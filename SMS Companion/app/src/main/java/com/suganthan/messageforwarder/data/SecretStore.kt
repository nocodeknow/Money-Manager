package com.suganthan.messageforwarder.data

import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.util.Log
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Encrypts the forwarding API key at rest using AndroidKeyStore (AES-256-GCM)
 * and transparently migrates any legacy plaintext preference.
 */
internal object SecretStore {
    private const val KEYSTORE_PROVIDER = "AndroidKeyStore"
    private const val KEY_ALIAS = "money_manager_forwarder_api_key_v1"
    private const val TRANSFORMATION = "AES/GCM/NoPadding"
    private const val GCM_TAG_BITS = 128
    private const val IV_BYTES = 12
    private const val LEGACY_PREF_KEY = "forwarding_api_key"
    private const val ENCRYPTED_PREF_KEY = "forwarding_api_key_enc"

    private fun getOrCreateKey(): SecretKey {
        val keyStore = KeyStore.getInstance(KEYSTORE_PROVIDER).apply { load(null) }
        val existing = keyStore.getKey(KEY_ALIAS, null) as? SecretKey
        if (existing != null) return existing
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE_PROVIDER)
        generator.init(
            KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        )
        return generator.generateKey()
    }

    fun getApiKey(prefs: SharedPreferences): String {
        val encoded = prefs.getString(ENCRYPTED_PREF_KEY, null)
        if (!encoded.isNullOrEmpty()) {
            return try {
                val combined = Base64.decode(encoded, Base64.NO_WRAP)
                if (combined.size <= IV_BYTES) return ""
                val iv = combined.copyOfRange(0, IV_BYTES)
                val ciphertext = combined.copyOfRange(IV_BYTES, combined.size)
                val cipher = Cipher.getInstance(TRANSFORMATION)
                cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(GCM_TAG_BITS, iv))
                String(cipher.doFinal(ciphertext), Charsets.UTF_8)
            } catch (e: Exception) {
                Log.e("SecretStore", "Could not decrypt forwarding API key", e)
                ""
            }
        }
        val legacy = prefs.getString(LEGACY_PREF_KEY, null)?.trim().orEmpty()
        if (legacy.isNotEmpty()) {
            setApiKey(prefs, legacy)
            return legacy
        }
        return ""
    }

    fun setApiKey(prefs: SharedPreferences, rawKey: String) {
        val key = rawKey.trim()
        if (key.isEmpty()) {
            prefs.edit().remove(ENCRYPTED_PREF_KEY).remove(LEGACY_PREF_KEY).apply()
            return
        }
        try {
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
            val ciphertext = cipher.doFinal(key.toByteArray(Charsets.UTF_8))
            val combined = ByteArray(cipher.iv.size + ciphertext.size)
            System.arraycopy(cipher.iv, 0, combined, 0, cipher.iv.size)
            System.arraycopy(ciphertext, 0, combined, cipher.iv.size, ciphertext.size)
            val encoded = Base64.encodeToString(combined, Base64.NO_WRAP)
            prefs.edit()
                .putString(ENCRYPTED_PREF_KEY, encoded)
                .remove(LEGACY_PREF_KEY)
                .apply()
        } catch (e: Exception) {
            Log.e("SecretStore", "Could not encrypt forwarding API key", e)
        }
    }
}
