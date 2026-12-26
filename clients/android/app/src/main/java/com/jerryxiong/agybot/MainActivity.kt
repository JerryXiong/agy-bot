package com.jerryxiong.agybot

import android.content.Intent
import android.content.res.Configuration
import android.os.Bundle
import android.os.LocaleList
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.LocalActivityResultRegistryOwner
import androidx.activity.compose.LocalOnBackPressedDispatcherOwner
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DrawerValue
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.ModalNavigationDrawer
import androidx.compose.material3.Text
import androidx.compose.material3.rememberDrawerState
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jerryxiong.agybot.data.api.AppLanguage
import com.jerryxiong.agybot.state.AgyBotStore
import com.jerryxiong.agybot.ui.chat.ChatScreen
import com.jerryxiong.agybot.ui.drawer.DrawerSidebar
import com.jerryxiong.agybot.ui.pairing.PairingScreen
import com.jerryxiong.agybot.ui.sheets.QuickModelSheetContent
import com.jerryxiong.agybot.ui.sheets.SettingsSheetContent
import com.jerryxiong.agybot.ui.theme.AgyBotTheme
import com.jerryxiong.agybot.ui.theme.AgyTheme
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.util.Locale

class MainActivity : ComponentActivity() {
    private val store: AgyBotStore
        get() = (application as AgyBotApplication).store

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        handleDeepLink(intent)

        setContent {
            AgyBotRoot(activity = this, store = store)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleDeepLink(intent)
    }

    private fun handleDeepLink(intent: Intent?) {
        val data = intent?.dataString ?: return
        if (data.startsWith("agybot://pair", ignoreCase = true)) {
            store.handleIncomingPairingUri(data)
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AgyBotRoot(activity: ComponentActivity, store: AgyBotStore) {
    val uiState by store.state.collectAsState()
    val drawerState = rememberDrawerState(DrawerValue.Closed)
    val scope = rememberCoroutineScope()
    val keyboardController = LocalSoftwareKeyboardController.current

    var showPairingSheet by remember { mutableStateOf(false) }
    var showQuickSwitcher by remember { mutableStateOf(false) }
    var showSettingsSheet by remember { mutableStateOf(false) }

    // Dismiss soft keyboard whether drawer opens via tap or edge swipe
    LaunchedEffect(drawerState.targetValue) {
        if (drawerState.targetValue == DrawerValue.Open) {
            keyboardController?.hide()
        }
    }

    // Close modal sheets cleanly if user removes the last host profile (falls back to onboarding PairingScreen)
    LaunchedEffect(uiState.profiles.isEmpty()) {
        if (uiState.profiles.isEmpty()) {
            showSettingsSheet = false
            showQuickSwitcher = false
            showPairingSheet = false
        }
    }

    LaunchedEffect(uiState.incomingPairingUri, uiState.profiles.isEmpty()) {
        if (!uiState.incomingPairingUri.isNullOrBlank() && uiState.profiles.isNotEmpty()) {
            showSettingsSheet = false
            showQuickSwitcher = false
            showPairingSheet = true
        }
    }

    LaunchedEffect(uiState.toastMessage) {
        if (!uiState.toastMessage.isNullOrBlank()) {
            delay(2600)
            store.clearToast()
        }
    }

    // Apply in-app EN / ZH locale override cleanly
    val baseContext = LocalContext.current
    val baseConfig = LocalConfiguration.current
    val effectiveLocale = remember(uiState.language, baseConfig) {
        when (uiState.language) {
            AppLanguage.EN -> Locale.ENGLISH
            AppLanguage.ZH -> Locale.SIMPLIFIED_CHINESE
            AppLanguage.AUTO -> baseConfig.locales[0] ?: Locale.getDefault()
        }
    }
    val localizedConfig = remember(baseConfig, effectiveLocale) {
        Configuration(baseConfig).apply {
            setLocale(effectiveLocale)
            setLocales(LocaleList(effectiveLocale))
        }
    }
    val localizedContext = remember(baseContext, localizedConfig) {
        baseContext.createConfigurationContext(localizedConfig)
    }
    val isZh = effectiveLocale.language.startsWith("zh", ignoreCase = true)
    val isDark = when (uiState.appearance) {
        com.jerryxiong.agybot.data.api.AppAppearance.SYSTEM -> isSystemInDarkTheme()
        com.jerryxiong.agybot.data.api.AppAppearance.DARK -> true
        com.jerryxiong.agybot.data.api.AppAppearance.LIGHT -> false
    }

    LaunchedEffect(isDark) {
        val barStyle = if (isDark) {
            SystemBarStyle.dark(android.graphics.Color.TRANSPARENT)
        } else {
            SystemBarStyle.light(android.graphics.Color.TRANSPARENT, android.graphics.Color.TRANSPARENT)
        }
        activity.enableEdgeToEdge(statusBarStyle = barStyle, navigationBarStyle = barStyle)
    }

    CompositionLocalProvider(
        LocalConfiguration provides localizedConfig,
        LocalContext provides localizedContext,
        LocalActivityResultRegistryOwner provides activity,
        LocalOnBackPressedDispatcherOwner provides activity,
    ) {
        AgyBotTheme(appearance = uiState.appearance) {
            val colors = AgyTheme.colors
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(colors.canvasBackground),
            ) {
                if (uiState.profiles.isEmpty()) {
                    PairingScreen(
                        uiState = uiState,
                        store = store,
                        canDismiss = false,
                        onDismiss = {},
                        modifier = Modifier.fillMaxSize(),
                    )
                } else {
                    ModalNavigationDrawer(
                        drawerState = drawerState,
                        drawerContent = {
                            DrawerSidebar(
                                uiState = uiState,
                                apiClient = store.currentApiClient(),
                                isZh = isZh,
                                onSelectEntity = { id ->
                                    store.selectThread(id)
                                    scope.launch { drawerState.close() }
                                },
                                onNewSession = { botId ->
                                    store.createNewSession(botId)
                                    scope.launch { drawerState.close() }
                                },
                                onActivateSession = { botId, sessId ->
                                    store.activateSession(botId, sessId)
                                    scope.launch { drawerState.close() }
                                },
                                onDeleteSession = { botId, sessId ->
                                    store.deleteSession(botId, sessId)
                                },
                                onSwitchProfile = { profileId ->
                                    store.switchProfile(profileId)
                                    scope.launch { drawerState.close() }
                                },
                                onReconnect = {
                                    store.reconnectNow()
                                },
                                onOpenSettings = {
                                    keyboardController?.hide()
                                    scope.launch {
                                        drawerState.close()
                                        showSettingsSheet = true
                                    }
                                },
                            )
                        },
                    ) {
                        ChatScreen(
                            uiState = uiState,
                            store = store,
                            isZh = isZh,
                            onOpenDrawer = {
                                keyboardController?.hide()
                                scope.launch { drawerState.open() }
                            },
                            onOpenQuickSwitcher = {
                                keyboardController?.hide()
                                showQuickSwitcher = true
                            },
                        )
                    }
                }

                if (showPairingSheet) {
                    val pairingSheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
                    ModalBottomSheet(
                        onDismissRequest = {
                            showPairingSheet = false
                            store.clearIncomingPairingUri()
                        },
                        sheetState = pairingSheetState,
                        containerColor = colors.canvasBackground,
                    ) {
                        CompositionLocalProvider(
                            LocalConfiguration provides localizedConfig,
                            LocalContext provides localizedContext,
                            LocalActivityResultRegistryOwner provides activity,
                            LocalOnBackPressedDispatcherOwner provides activity,
                        ) {
                            PairingScreen(
                                uiState = uiState,
                                store = store,
                                canDismiss = true,
                                onDismiss = {
                                    scope.launch {
                                        try {
                                            pairingSheetState.hide()
                                        } finally {
                                            showPairingSheet = false
                                            store.clearIncomingPairingUri()
                                        }
                                    }
                                },
                            )
                        }
                    }
                }

                if (showQuickSwitcher) {
                    ModalBottomSheet(
                        onDismissRequest = { showQuickSwitcher = false },
                        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
                        containerColor = colors.canvasBackground,
                    ) {
                        CompositionLocalProvider(
                            LocalConfiguration provides localizedConfig,
                            LocalContext provides localizedContext,
                            LocalActivityResultRegistryOwner provides activity,
                            LocalOnBackPressedDispatcherOwner provides activity,
                        ) {
                            QuickModelSheetContent(
                                uiState = uiState,
                                onSelectModel = { botId, engine, model ->
                                    store.switchModel(botId, engine, model)
                                },
                                onDismiss = { showQuickSwitcher = false },
                            )
                        }
                    }
                }

                if (showSettingsSheet) {
                    val settingsSheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
                    ModalBottomSheet(
                        onDismissRequest = { showSettingsSheet = false },
                        sheetState = settingsSheetState,
                        containerColor = colors.canvasBackground,
                    ) {
                        CompositionLocalProvider(
                            LocalConfiguration provides localizedConfig,
                            LocalContext provides localizedContext,
                            LocalActivityResultRegistryOwner provides activity,
                            LocalOnBackPressedDispatcherOwner provides activity,
                        ) {
                            SettingsSheetContent(
                                uiState = uiState,
                                store = store,
                                onOpenPairing = {
                                    scope.launch {
                                        try {
                                            settingsSheetState.hide()
                                        } finally {
                                            showSettingsSheet = false
                                        }
                                        // Allow Settings Dialog window to detach cleanly before presenting PairingSheet
                                        delay(80)
                                        showPairingSheet = true
                                    }
                                },
                                onDismiss = {
                                    scope.launch {
                                        try {
                                            settingsSheetState.hide()
                                        } finally {
                                            showSettingsSheet = false
                                        }
                                    }
                                },
                            )
                        }
                    }
                }

                uiState.toastMessage?.let { msg ->
                    Text(
                        text = msg,
                        color = Color.White,
                        fontSize = 13.sp,
                        modifier = Modifier
                            .align(Alignment.BottomCenter)
                            .padding(bottom = 96.dp, start = 20.dp, end = 20.dp)
                            .clip(RoundedCornerShape(999.dp))
                            .background(Color(0xE6111827))
                            .padding(horizontal = 16.dp, vertical = 9.dp),
                    )
                }
            }
        }
    }
}
