package com.jerryxiong.agybot.data.db

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import com.jerryxiong.agybot.data.api.AgyJson
import com.jerryxiong.agybot.data.api.ChatMessage
import com.jerryxiong.agybot.data.api.Entity
import kotlinx.serialization.encodeToString

@androidx.room.Entity(tableName = "cached_entities", primaryKeys = ["serverId", "entityId"])
data class CachedEntityRecord(
    val serverId: String,
    val entityId: String,
    val payloadJson: String,
    val updatedAtMs: Long,
)

@androidx.room.Entity(tableName = "cached_messages", primaryKeys = ["serverId", "messageId"])
data class CachedMessageRecord(
    val serverId: String,
    val threadId: String,
    val messageId: String,
    val seq: Int,
    val payloadJson: String,
)

@Dao
interface AgyBotCacheDao {
    @Query("SELECT * FROM cached_entities WHERE serverId = :serverId")
    suspend fun listEntities(serverId: String): List<CachedEntityRecord>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertEntities(records: List<CachedEntityRecord>)

    @Query("DELETE FROM cached_entities WHERE serverId = :serverId AND entityId = :entityId")
    suspend fun deleteEntity(serverId: String, entityId: String)

    @Query("DELETE FROM cached_entities WHERE serverId = :serverId")
    suspend fun clearEntities(serverId: String)

    @Query("SELECT * FROM cached_messages WHERE serverId = :serverId AND threadId = :threadId ORDER BY seq ASC")
    suspend fun listMessages(serverId: String, threadId: String): List<CachedMessageRecord>

    @Query("SELECT * FROM cached_messages WHERE serverId = :serverId ORDER BY seq ASC")
    suspend fun listAllMessages(serverId: String): List<CachedMessageRecord>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertMessages(records: List<CachedMessageRecord>)

    @Query("DELETE FROM cached_messages WHERE serverId = :serverId AND threadId = :threadId")
    suspend fun clearThreadMessages(serverId: String, threadId: String)

    @Query("DELETE FROM cached_messages WHERE serverId = :serverId")
    suspend fun clearAllMessages(serverId: String)
}

@Database(
    entities = [CachedEntityRecord::class, CachedMessageRecord::class],
    version = 1,
    exportSchema = false,
)
abstract class AgyBotDatabase : RoomDatabase() {
    abstract fun cacheDao(): AgyBotCacheDao

    companion object {
        @Volatile
        private var INSTANCE: AgyBotDatabase? = null

        fun getInstance(context: Context): AgyBotDatabase =
            INSTANCE ?: synchronized(this) {
                INSTANCE ?: Room.databaseBuilder(
                    context.applicationContext,
                    AgyBotDatabase::class.java,
                    "agy_bot_cache.db",
                ).fallbackToDestructiveMigration(dropAllTables = true)
                    .build()
                    .also { INSTANCE = it }
            }
    }
}

class LocalCacheRepository(private val dao: AgyBotCacheDao) {
    suspend fun loadEntities(serverId: String): List<Entity> =
        dao.listEntities(serverId).mapNotNull { rec ->
            runCatching { AgyJson.decodeFromString<Entity>(rec.payloadJson) }.getOrNull()
        }

    suspend fun saveEntities(serverId: String, entities: List<Entity>) {
        val now = System.currentTimeMillis()
        dao.upsertEntities(
            entities.map { entity ->
                CachedEntityRecord(
                    serverId = serverId,
                    entityId = entity.id,
                    payloadJson = AgyJson.encodeToString(entity),
                    updatedAtMs = now,
                )
            }
        )
    }

    suspend fun saveEntity(serverId: String, entity: Entity) {
        saveEntities(serverId, listOf(entity))
    }

    suspend fun deleteEntity(serverId: String, entityId: String) {
        dao.deleteEntity(serverId, entityId)
        dao.clearThreadMessages(serverId, entityId)
    }

    suspend fun loadAllMessagesByThread(serverId: String): Map<String, List<ChatMessage>> {
        val records = dao.listAllMessages(serverId)
        val out = LinkedHashMap<String, MutableList<ChatMessage>>()
        for (rec in records) {
            val msg = runCatching { AgyJson.decodeFromString<ChatMessage>(rec.payloadJson) }.getOrNull() ?: continue
            out.getOrPut(rec.threadId) { mutableListOf() }.add(msg)
        }
        return out
    }

    suspend fun saveMessages(serverId: String, threadId: String, messages: List<ChatMessage>) {
        if (messages.isEmpty()) return
        dao.upsertMessages(
            messages.map { msg ->
                CachedMessageRecord(
                    serverId = serverId,
                    threadId = threadId,
                    messageId = msg.id,
                    seq = msg.seq,
                    payloadJson = AgyJson.encodeToString(msg),
                )
            }
        )
    }

    suspend fun clearThread(serverId: String, threadId: String) {
        dao.clearThreadMessages(serverId, threadId)
    }

    suspend fun clearServer(serverId: String) {
        dao.clearEntities(serverId)
        dao.clearAllMessages(serverId)
    }
}
