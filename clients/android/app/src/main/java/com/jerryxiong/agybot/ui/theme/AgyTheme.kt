package com.jerryxiong.agybot.ui.theme

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.jerryxiong.agybot.data.api.AgyBotApiClient
import com.jerryxiong.agybot.data.api.AppAppearance
import com.jerryxiong.agybot.data.api.Entity
import com.jerryxiong.agybot.util.SyntaxTokenKind

@Immutable
data class AgyColors(
    val isDark: Boolean,
    val canvasBackground: Color,
    val elevatedSurface: Color,
    val composerSurface: Color,
    val userBubble: Color,
    val userBubbleText: Color,
    val userBubbleBorder: Color,
    val assistantBubble: Color,
    val floatingControlBg: Color,
    val codeBackground: Color,
    val codeHeader: Color,
    val hairline: Color,
    val accent: Color,
    val textPrimary: Color,
    val textSecondary: Color,
    val subtleText: Color,
    val warning: Color,
    val danger: Color,
    val success: Color,
) {
    fun syntaxColor(kind: SyntaxTokenKind): Color = if (isDark) {
        when (kind) {
            SyntaxTokenKind.PLAIN -> Color(0xFFE6EDF3)
            SyntaxTokenKind.KEYWORD -> Color(0xFFFF7B72)
            SyntaxTokenKind.STRING -> Color(0xFFA5D6FF)
            SyntaxTokenKind.COMMENT -> Color(0xFF8B949E)
            SyntaxTokenKind.NUMBER -> Color(0xFF79C0FF)
            SyntaxTokenKind.TYPE_NAME -> Color(0xFFFFA657)
            SyntaxTokenKind.PROPERTY -> Color(0xFF7EE787)
        }
    } else {
        when (kind) {
            SyntaxTokenKind.PLAIN -> Color(0xFF1F2328)
            SyntaxTokenKind.KEYWORD -> Color(0xFFCF222E)
            SyntaxTokenKind.STRING -> Color(0xFF0A3069)
            SyntaxTokenKind.COMMENT -> Color(0xFF6E7781)
            SyntaxTokenKind.NUMBER -> Color(0xFF0550AE)
            SyntaxTokenKind.TYPE_NAME -> Color(0xFF953800)
            SyntaxTokenKind.PROPERTY -> Color(0xFF116329)
        }
    }
}

private val DarkAgyColors = AgyColors(
    isDark = true,
    canvasBackground = Color(0xFF0A0D12),
    elevatedSurface = Color(0xFF131822),
    composerSurface = Color(0xFF161D29),
    userBubble = Color(0xFF232B3B),
    userBubbleText = Color(0xFFF8FAFC),
    userBubbleBorder = Color.White.copy(alpha = 0.08f),
    assistantBubble = Color(0xFF151B26),
    floatingControlBg = Color(0xFF171E2B),
    codeBackground = Color(0xFF080B11),
    codeHeader = Color(0xFF111722),
    hairline = Color.White.copy(alpha = 0.08f),
    accent = Color(0xFF38BDF8),
    textPrimary = Color(0xFFF1F5F9),
    textSecondary = Color(0xFF94A3B8),
    subtleText = Color.White.copy(alpha = 0.52f),
    warning = Color(0xFFF59E0B),
    danger = Color(0xFFEF4444),
    success = Color(0xFF22C55E),
)

private val LightAgyColors = AgyColors(
    isDark = false,
    canvasBackground = Color(0xFFFFFFFF),
    elevatedSurface = Color(0xFFF5F7FA),
    composerSurface = Color(0xFFF2F4F8),
    userBubble = Color(0xFF111318),
    userBubbleText = Color(0xFFFFFFFF),
    userBubbleBorder = Color.Transparent,
    assistantBubble = Color(0xFFF2F3F6),
    floatingControlBg = Color(0xFFFFFFFF),
    codeBackground = Color(0xFFF8FAFC),
    codeHeader = Color(0xFFECEFF4),
    hairline = Color.Black.copy(alpha = 0.08f),
    accent = Color(0xFF2563EB),
    textPrimary = Color(0xFF0F172A),
    textSecondary = Color(0xFF475569),
    subtleText = Color.Black.copy(alpha = 0.48f),
    warning = Color(0xFFD97706),
    danger = Color(0xFFDC2626),
    success = Color(0xFF16A34A),
)

val LocalAgyColors = staticCompositionLocalOf { DarkAgyColors }

object AgyTheme {
    val colors: AgyColors
        @Composable
        get() = LocalAgyColors.current
}

@Composable
fun AgyBotTheme(
    appearance: AppAppearance,
    content: @Composable () -> Unit,
) {
    val useDark = when (appearance) {
        AppAppearance.SYSTEM -> isSystemInDarkTheme()
        AppAppearance.DARK -> true
        AppAppearance.LIGHT -> false
    }
    val agyColors = if (useDark) DarkAgyColors else LightAgyColors
    val m3Scheme = if (useDark) {
        darkColorScheme(
            primary = agyColors.accent,
            onPrimary = Color(0xFF06101B),
            background = agyColors.canvasBackground,
            onBackground = agyColors.textPrimary,
            surface = agyColors.elevatedSurface,
            onSurface = agyColors.textPrimary,
            surfaceVariant = agyColors.composerSurface,
            onSurfaceVariant = agyColors.textSecondary,
            outline = agyColors.hairline,
            error = agyColors.danger,
        )
    } else {
        lightColorScheme(
            primary = agyColors.accent,
            onPrimary = Color.White,
            background = agyColors.canvasBackground,
            onBackground = agyColors.textPrimary,
            surface = agyColors.elevatedSurface,
            onSurface = agyColors.textPrimary,
            surfaceVariant = agyColors.composerSurface,
            onSurfaceVariant = agyColors.textSecondary,
            outline = agyColors.hairline,
            error = agyColors.danger,
        )
    }

    CompositionLocalProvider(LocalAgyColors provides agyColors) {
        MaterialTheme(
            colorScheme = m3Scheme,
            content = content,
        )
    }
}

fun parseHexColor(hex: String, fallback: Color = Color(0xFF5EB5F7)): Color {
    val clean = hex.trim().removePrefix("#")
    if (clean.length != 6) return fallback
    return runCatching {
        val rgb = clean.toLong(16)
        Color(
            red = ((rgb shr 16) and 0xFF).toInt() / 255f,
            green = ((rgb shr 8) and 0xFF).toInt() / 255f,
            blue = (rgb and 0xFF).toInt() / 255f,
            alpha = 1f,
        )
    }.getOrDefault(fallback)
}

@Composable
fun AgyBrandMark(size: Dp = 44.dp, modifier: Modifier = Modifier) {
    Canvas(modifier = modifier.size(size)) {
        val s = minOf(this.size.width, this.size.height)
        val scale = s / 512f
        fun pt(x: Float, y: Float) = Offset(x * scale, y * scale)

        drawRoundRect(
            brush = Brush.linearGradient(
                colors = listOf(Color(0xFF1B2947), Color(0xFF070B14)),
                start = pt(120f, 60f),
                end = pt(420f, 460f),
            ),
            topLeft = pt(36f, 36f),
            size = Size(440f * scale, 440f * scale),
            cornerRadius = CornerRadius(108f * scale, 108f * scale),
        )
        drawRoundRect(
            brush = Brush.linearGradient(
                colors = listOf(Color(0xFF7DD3FC).copy(alpha = 0.65f), Color(0xFF2DD4BF).copy(alpha = 0.5f)),
                start = pt(56f, 44f),
                end = pt(456f, 468f),
            ),
            topLeft = pt(36f, 36f),
            size = Size(440f * scale, 440f * scale),
            cornerRadius = CornerRadius(108f * scale, 108f * scale),
            style = Stroke(width = maxOf(1f, 4f * scale)),
        )

        val leftWing = Path().apply {
            moveTo(256f * scale, 106f * scale)
            lineTo(144f * scale, 382f * scale)
            lineTo(208f * scale, 382f * scale)
            lineTo(256f * scale, 266f * scale)
            close()
        }
        val rightWing = Path().apply {
            moveTo(256f * scale, 106f * scale)
            lineTo(368f * scale, 382f * scale)
            lineTo(304f * scale, 382f * scale)
            lineTo(256f * scale, 266f * scale)
            close()
        }
        val diamond = Path().apply {
            moveTo(256f * scale, 312f * scale)
            lineTo(282f * scale, 344f * scale)
            lineTo(256f * scale, 376f * scale)
            lineTo(230f * scale, 344f * scale)
            close()
        }

        drawPath(
            leftWing,
            brush = Brush.linearGradient(
                colors = listOf(Color(0xFFE0F2FE), Color(0xFF38BDF8), Color(0xFF2563EB)),
                start = pt(256f, 106f),
                end = pt(180f, 382f),
            ),
        )
        drawPath(
            rightWing,
            brush = Brush.linearGradient(
                colors = listOf(Color(0xFFC7D2FE), Color(0xFF6366F1), Color(0xFF3730A3)),
                start = pt(256f, 106f),
                end = pt(340f, 382f),
            ),
        )
        drawPath(
            diamond,
            brush = Brush.linearGradient(
                colors = listOf(Color(0xFF67E8F9), Color(0xFF2DD4BF)),
                start = pt(256f, 312f),
                end = pt(256f, 376f),
            ),
        )

        rotate(degrees = -22f, pivot = pt(256f, 256f)) {
            drawOval(
                brush = Brush.linearGradient(
                    colors = listOf(Color(0xFF38BDF8).copy(alpha = 0.6f), Color(0xFF34D399).copy(alpha = 0.9f)),
                    start = pt(104f, 318f),
                    end = pt(408f, 194f),
                ),
                topLeft = pt(92f, 196f),
                size = Size(328f * scale, 120f * scale),
                style = Stroke(width = maxOf(1.2f, 8f * scale)),
            )
        }
        drawCircle(Color(0xFF34D399), radius = 16f * scale, center = pt(404f, 197f))
        drawCircle(Color(0xFF38BDF8), radius = 13f * scale, center = pt(109f, 315f))
    }
}

@Composable
fun EntityAvatar(
    entity: Entity,
    apiClient: AgyBotApiClient?,
    size: Dp = 36.dp,
    modifier: Modifier = Modifier,
) {
    val bg1 = parseHexColor(entity.bg1, Color(0xFF1E3A5F))
    val bg2 = parseHexColor(entity.bg2, Color(0xFF0F223A))
    val fg = parseHexColor(entity.color, Color(0xFF5EB5F7))
    val resolvedAvatar = if (entity.avatarUrl.isNotBlank() && apiClient != null) {
        apiClient.resolveAssetUrl(entity.avatarUrl)
    } else {
        ""
    }

    Box(
        modifier = modifier
            .size(size)
            .clip(CircleShape)
            .background(Brush.linearGradient(listOf(bg1, bg2))),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = entity.short.ifBlank { entity.name.take(2) }.uppercase(),
            color = fg,
            fontSize = (size.value * 0.36f).sp,
            fontWeight = FontWeight.SemiBold,
            maxLines = 1,
        )
        if (resolvedAvatar.isNotBlank()) {
            AsyncImage(
                model = resolvedAvatar,
                contentDescription = entity.name,
                contentScale = ContentScale.Crop,
                modifier = Modifier
                    .size(size)
                    .clip(CircleShape),
            )
        }
    }
}
