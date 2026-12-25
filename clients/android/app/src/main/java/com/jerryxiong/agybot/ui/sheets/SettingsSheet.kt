package com.jerryxiong.agybot.ui.sheets

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jerryxiong.agybot.BuildConfig
import com.jerryxiong.agybot.R
import com.jerryxiong.agybot.data.api.AppAppearance
import com.jerryxiong.agybot.data.api.AppLanguage
import com.jerryxiong.agybot.state.AgyBotStore
import com.jerryxiong.agybot.state.AgyBotUiState
import com.jerryxiong.agybot.ui.theme.AgyTheme

@Composable
fun SettingsSheetContent(
    uiState: AgyBotUiState,
    store: AgyBotStore,
    onOpenPairing: () -> Unit,
    onDismiss: () -> Unit,
) {
    val colors = AgyTheme.colors

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 18.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Text(
            text = stringResource(R.string.settings_title),
            color = colors.textPrimary,
            fontSize = 19.sp,
            fontWeight = FontWeight.Bold,
        )

        // Appearance
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(stringResource(R.string.appearance_section), color = colors.subtleText, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                val options = listOf(
                    AppAppearance.SYSTEM to stringResource(R.string.appearance_system),
                    AppAppearance.DARK to stringResource(R.string.appearance_dark),
                    AppAppearance.LIGHT to stringResource(R.string.appearance_light),
                )
                for ((mode, label) in options) {
                    val selected = uiState.appearance == mode
                    Text(
                        text = label,
                        color = if (selected) colors.accent else colors.textPrimary,
                        fontSize = 13.sp,
                        fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(10.dp))
                            .background(if (selected) colors.accent.copy(alpha = 0.14f) else colors.elevatedSurface)
                            .border(
                                1.dp,
                                if (selected) colors.accent.copy(alpha = 0.45f) else colors.hairline,
                                RoundedCornerShape(10.dp),
                            )
                            .clickable { store.setAppearance(mode) }
                            .padding(vertical = 10.dp, horizontal = 8.dp),
                    )
                }
            }
        }

        // Language
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(stringResource(R.string.language_section), color = colors.subtleText, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                val langs = listOf(
                    AppLanguage.AUTO to stringResource(R.string.language_auto),
                    AppLanguage.EN to stringResource(R.string.language_en),
                    AppLanguage.ZH to stringResource(R.string.language_zh),
                )
                for ((lang, label) in langs) {
                    val selected = uiState.language == lang
                    Text(
                        text = label,
                        color = if (selected) colors.accent else colors.textPrimary,
                        fontSize = 13.sp,
                        fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(10.dp))
                            .background(if (selected) colors.accent.copy(alpha = 0.14f) else colors.elevatedSurface)
                            .border(
                                1.dp,
                                if (selected) colors.accent.copy(alpha = 0.45f) else colors.hairline,
                                RoundedCornerShape(10.dp),
                            )
                            .clickable { store.setLanguage(lang) }
                            .padding(vertical = 10.dp, horizontal = 8.dp),
                    )
                }
            }
        }

        // Smart Background Run Guard toggle
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(12.dp))
                .background(colors.elevatedSurface)
                .border(1.dp, colors.hairline, RoundedCornerShape(12.dp))
                .padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(modifier = Modifier.weight(1f).padding(end = 10.dp)) {
                Text(stringResource(R.string.bg_service_section), color = colors.textPrimary, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                Spacer(modifier = Modifier.height(3.dp))
                Text(stringResource(R.string.bg_service_desc), color = colors.textSecondary, fontSize = 12.sp, lineHeight = 16.sp)
            }
            Switch(
                checked = uiState.backgroundGuardEnabled,
                onCheckedChange = { store.setBackgroundGuardEnabled(it) },
            )
        }

        // Connected Hosts
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(stringResource(R.string.servers_section), color = colors.subtleText, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                IconButton(onClick = { store.reconnectNow() }, modifier = Modifier.size(28.dp)) {
                    Icon(Icons.Rounded.Refresh, contentDescription = stringResource(R.string.reconnect_now), tint = colors.accent, modifier = Modifier.size(18.dp))
                }
            }
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(colors.elevatedSurface)
                    .border(1.dp, colors.hairline, RoundedCornerShape(12.dp)),
            ) {
                uiState.profiles.forEachIndexed { idx, profile ->
                    val active = profile.id == uiState.activeProfile?.id
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable {
                                store.switchProfile(profile.id)
                                onDismiss()
                            }
                            .padding(horizontal = 12.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(profile.name, color = colors.textPrimary, fontSize = 14.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(profile.baseUrl, color = colors.textSecondary, fontSize = 11.5.sp, fontFamily = FontFamily.Monospace, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                        if (active) {
                            Icon(Icons.Rounded.Check, contentDescription = null, tint = colors.accent, modifier = Modifier.size(18.dp))
                        }
                        IconButton(onClick = { store.removeProfile(profile.id) }, modifier = Modifier.size(30.dp)) {
                            Icon(Icons.Rounded.DeleteOutline, contentDescription = stringResource(R.string.delete), tint = colors.subtleText, modifier = Modifier.size(16.dp))
                        }
                    }
                    if (idx < uiState.profiles.lastIndex) {
                        HorizontalDivider(color = colors.hairline)
                    }
                }
            }
            OutlinedButton(
                onClick = {
                    onDismiss()
                    onOpenPairing()
                },
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(10.dp),
            ) {
                Text(stringResource(R.string.pair_another_mac))
            }
        }

        // App & Host Info
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(12.dp))
                .background(colors.elevatedSurface)
                .border(1.dp, colors.hairline, RoundedCornerShape(12.dp))
                .padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Text(stringResource(R.string.app_info_section), color = colors.subtleText, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold)
            Text(
                text = "Agy Bot Android v${BuildConfig.VERSION_NAME} (${BuildConfig.GIT_COMMIT})",
                color = colors.textPrimary,
                fontSize = 12.5.sp,
                fontFamily = FontFamily.Monospace,
            )
            if (uiState.hostVersion.isNotBlank()) {
                Text(
                    text = "Host Sidecar v${uiState.hostVersion}",
                    color = colors.textSecondary,
                    fontSize = 12.sp,
                    fontFamily = FontFamily.Monospace,
                )
            }
        }

        Spacer(modifier = Modifier.height(16.dp))
    }
}
