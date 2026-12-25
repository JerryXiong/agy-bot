package com.jerryxiong.agybot

import android.app.Application
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import coil3.ImageLoader
import coil3.PlatformContext
import coil3.SingletonImageLoader
import coil3.network.okhttp.OkHttpNetworkFetcherFactory
import com.jerryxiong.agybot.service.ActiveRunForegroundService
import com.jerryxiong.agybot.state.AgyBotStore
import okhttp3.OkHttpClient

class AgyBotApplication : Application(), SingletonImageLoader.Factory {
    lateinit var store: AgyBotStore
        private set

    override fun onCreate() {
        super.onCreate()
        ActiveRunForegroundService.ensureChannels(this)
        store = AgyBotStore(this)

        ProcessLifecycleOwner.get().lifecycle.addObserver(
            object : DefaultLifecycleObserver {
                override fun onStart(owner: LifecycleOwner) {
                    store.onEnterForeground()
                }

                override fun onStop(owner: LifecycleOwner) {
                    store.onEnterBackground()
                }
            }
        )
    }

    override fun newImageLoader(context: PlatformContext): ImageLoader {
        val authedClient = OkHttpClient.Builder()
            .addInterceptor { chain ->
                val client = store.currentApiClient()
                val reqBuilder = chain.request().newBuilder()
                val token = client?.token
                if (!token.isNullOrBlank()) {
                    reqBuilder.header("Authorization", "Bearer $token")
                    reqBuilder.header("X-Agy-Bot-Token", token)
                }
                chain.proceed(reqBuilder.build())
            }
            .build()

        return ImageLoader.Builder(context)
            .components {
                add(OkHttpNetworkFetcherFactory(callFactory = { authedClient }))
            }
            .build()
    }
}
