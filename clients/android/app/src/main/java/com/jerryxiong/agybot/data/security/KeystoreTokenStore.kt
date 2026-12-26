package com.jerryxiong.agybot.data.security

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import com.jerryxiong.agybot.data.api.AgyJson
import com.jerryxiong.agybot.data.api.AppAppearance
import com.jerryxiong.agybot.data.api.AppLanguage
import com.jerryxiong.agybot.data.api.ServerProfile
import kotlinx.serialization.encodeToString
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Pure Android Keystore (AES-256-GCM) credential store — zero GMS / deprecated library dependencies.
 */
class KeystoreTokenStore(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    private fun getOrCreateKey(): SecretKey {
        val ks = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        val existing = ks.getEntry(KEY_ALIAS, null) as? KeyStore.SecretKeyEntry
        if (existing != null) return existing.secretKey

        val keyGen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        val spec = KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        keyGen.init(spec)
        return keyGen.generateKey()
    }

    fun saveToken(serverId: String, token: String) {
        if (token.isBlank()) {
            deleteToken(serverId)
            return
        }
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
        val iv = cipher.iv
        val ciphertext = cipher.doFinal(token.toByteArray(StandardCharsets.UTF_8))
        val packed = ByteArray(1 + iv.size + ciphertext.size)
        packed[0] = iv.size.toByte()
        System.arraycopy(iv, 0, packed, 1, iv.size)
        System.arraycopy(ciphertext, 0, packed, 1 + iv.size, ciphertext.size)
        val encoded = Base64.encodeToString(packed, Base64.NO_WRAP)
        prefs.edit().putString("tok_$serverId", encoded).apply()
    }

    fun readToken(serverId: String): String? {
        val encoded = prefs.getString("tok_$serverId", null) ?: return null
        return runCatching {
            val packed = Base64.decode(encoded, Base64.NO_WRAP)
            if (packed.size < 14) return null
            val ivLen = packed[0].toInt() and 0xFF
            if (packed.size <= 1 + ivLen) return null
            val iv = packed.copyOfRange(1, 1 + ivLen)
            val ciphertext = packed.copyOfRange(1 + ivLen, packed.size)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(128, iv))
            String(cipher.doFinal(ciphertext), StandardCharsets.UTF_8)
        }.getOrNull()
    }

    fun deleteToken(serverId: String) {
        prefs.edit().remove("tok_$serverId").apply()
    }

    companion object {
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val KEY_ALIAS = "agy_bot_token_master_v1"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val PREFS_NAME = "agy_bot_secure_tokens"
    }
}

class ServerProfileStore(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun loadProfiles(): List<ServerProfile> {
        val raw = prefs.getString(KEY_PROFILES, null) ?: return emptyList()
        return runCatching { AgyJson.decodeFromString<List<ServerProfile>>(raw) }.getOrDefault(emptyList())
    }

    fun saveProfiles(profiles: List<ServerProfile>) {
        prefs.edit().putString(KEY_PROFILES, AgyJson.encodeToString(profiles)).apply()
    }

    var activeServerId: String?
        get() = prefs.getString(KEY_ACTIVE_SERVER, null)
        set(value) {
            prefs.edit().putString(KEY_ACTIVE_SERVER, value).apply()
        }

    var appearance: AppAppearance
        get() = AppAppearance.fromKey(prefs.getString(KEY_APPEARANCE, null))
        set(value) {
            prefs.edit().putString(KEY_APPEARANCE, value.key).apply()
        }

    var language: AppLanguage
        get() = AppLanguage.fromKey(prefs.getString(KEY_LANGUAGE, null))
        set(value) {
            prefs.edit().putString(KEY_LANGUAGE, value.key).apply()
        }

    var backgroundGuardEnabled: Boolean
        get() = prefs.getBoolean(KEY_BG_GUARD, true)
        set(value) {
            prefs.edit().putBoolean(KEY_BG_GUARD, value).apply()
        }

    companion object {
        private const val PREFS_NAME = "agy_bot_app_prefs"
        private const val KEY_PROFILES = "server_profiles"
        private const val KEY_ACTIVE_SERVER = "active_server_id"
        private const val KEY_APPEARANCE = "appearance"
        private const val KEY_LANGUAGE = "language"
        private const val KEY_BG_GUARD = "bg_guard_enabled"
    }
}
