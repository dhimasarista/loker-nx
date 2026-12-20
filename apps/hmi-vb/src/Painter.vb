' Drawing primitives of the HMI: colours, fonts, rounded buttons, locker
' cells and text that shrinks to fit its box. Sizes come from the client
' height (U = 1% of it, like the web's dvh) with a pixel floor, so one layout
' fits 800x480, 1024x600 and grows on larger screens.

Imports System.Collections.Generic
Imports System.Drawing
Imports System.Drawing.Drawing2D
Imports System.Drawing.Text

''' <summary>Colours of the web's hero surface and map cells (apps/web/app/globals.css).</summary>
Public NotInheritable Class Palette
    Public Shared ReadOnly Hero As Color = ColorTranslator.FromHtml("#151515")
    Public Shared ReadOnly Foreground As Color = ColorTranslator.FromHtml("#f4f4f2")
    Public Shared ReadOnly Muted As Color = ColorTranslator.FromHtml("#a8a8a3")
    Public Shared ReadOnly Border As Color = ColorTranslator.FromHtml("#2e2e2e")
    Public Shared ReadOnly Raised As Color = ColorTranslator.FromHtml("#1f1f1f")
    Public Shared ReadOnly Edge As Color = ColorTranslator.FromHtml("#75756f")
    Public Shared ReadOnly OkCell As Color = ColorTranslator.FromHtml("#6ad6a0")
    Public Shared ReadOnly UseCell As Color = ColorTranslator.FromHtml("#86acf6")
    Public Shared ReadOnly WarnCell As Color = ColorTranslator.FromHtml("#f0cb5c")
    Public Shared ReadOnly AlertCell As Color = ColorTranslator.FromHtml("#f28098")
    Public Shared ReadOnly OffCell As Color = ColorTranslator.FromHtml("#2a2a2a")
    Public Shared ReadOnly OffEdge As Color = ColorTranslator.FromHtml("#6a6a66")
    Public Shared ReadOnly CellInk As Color = ColorTranslator.FromHtml("#121212")

    Public Const FontBody As String = "Segoe UI"
    Public Const FontSemibold As String = "Segoe UI Semibold"
    Public Const FontBlack As String = "Segoe UI Black"
End Class

Public Enum ButtonKind
    Primary
    Secondary
End Enum

''' <summary>A tappable rectangle and the action it triggers.</summary>
Public NotInheritable Class HitRegion
    Public ReadOnly Bounds As Rectangle
    Public ReadOnly Action As String

    Public Sub New(bounds As Rectangle, action As String)
        Me.Bounds = bounds
        Me.Action = action
    End Sub
End Class

Public Class Painter
    Public Const MinTouch As Integer = 48

    Private Shared ReadOnly Fonts As New Dictionary(Of String, Font)()

    Protected ReadOnly G As Graphics
    Protected ReadOnly Area As Size
    ''' <summary>1% of the client height.</summary>
    Protected ReadOnly U As Single
    Private ReadOnly _regions As New List(Of HitRegion)()
    Private ReadOnly _pressed As String

    Public Sub New(g As Graphics, size As Size, pressed As String)
        Me.G = g
        Area = size
        U = size.Height / 100.0F
        _pressed = pressed
        g.SmoothingMode = SmoothingMode.AntiAlias
        g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit
        g.PixelOffsetMode = PixelOffsetMode.HighQuality
    End Sub

    ''' <summary>Action of the region under a finger that is still down, for pressed styling.</summary>
    Protected ReadOnly Property PressedAction As String
        Get
            Return _pressed
        End Get
    End Property

    Public ReadOnly Property Regions As List(Of HitRegion)
        Get
            Return _regions
        End Get
    End Property

    ''' <summary>max(floor px, k * U): the web's text-[max(40px,9dvh)].</summary>
    Protected Function Sz(floor As Single, k As Single) As Single
        Return Math.Max(floor, k * U)
    End Function

    Protected Sub AddRegion(bounds As Rectangle, action As String)
        _regions.Add(New HitRegion(bounds, action))
    End Sub

    Public Shared Function GetFont(family As String, px As Single, style As FontStyle) As Font
        Dim size = Math.Max(8, CInt(Math.Round(px)))
        Dim key = family & "|" & size & "|" & CInt(style)
        Dim f As Font = Nothing
        If Not Fonts.TryGetValue(key, f) Then
            f = New Font(family, size, style, GraphicsUnit.Pixel)
            Fonts(key) = f
        End If
        Return f
    End Function

    Public Shared Function Rounded(r As RectangleF, radius As Single) As GraphicsPath
        Dim path As New GraphicsPath()
        Dim d = Math.Max(1.0F, Math.Min(radius * 2, Math.Min(r.Width, r.Height)))
        path.AddArc(r.X, r.Y, d, d, 180, 90)
        path.AddArc(r.Right - d, r.Y, d, d, 270, 90)
        path.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90)
        path.AddArc(r.X, r.Bottom - d, d, d, 90, 90)
        path.CloseFigure()
        Return path
    End Function

    Protected ReadOnly Property Radius As Single
        Get
            Return Math.Max(10, 2.2F * U)
        End Get
    End Property

    Protected Sub FillRounded(r As RectangleF, fill As Color, Optional edge As Color = Nothing,
                              Optional edgeWidth As Single = 2)
        Using path = Rounded(r, Radius)
            Using b As New SolidBrush(fill)
                G.FillPath(b, path)
            End Using
            If edge <> Color.Empty Then
                Using p As New Pen(edge, edgeWidth)
                    G.DrawPath(p, path)
                End Using
            End If
        End Using
    End Sub

    ' ---- text -----------------------------------------------------------------

    Protected Shared Function Format(align As StringAlignment, valign As StringAlignment,
                                     wrap As Boolean) As StringFormat
        ' Typographic: no GDI+ side padding, so text lines up with the buttons' left edge.
        Dim f As New StringFormat(StringFormat.GenericTypographic)
        f.Alignment = align
        f.LineAlignment = valign
        f.Trimming = StringTrimming.EllipsisWord
        ' LineLimit would hide a line whose box is a pixel short; keep partial lines.
        f.FormatFlags = f.FormatFlags And Not StringFormatFlags.LineLimit
        If Not wrap Then f.FormatFlags = f.FormatFlags Or StringFormatFlags.NoWrap
        Return f
    End Function

    ''' <summary>Height of text wrapped to width.</summary>
    Protected Function TextHeight(text As String, font As Font, width As Single) As Single
        Using f = Format(StringAlignment.Near, StringAlignment.Near, True)
            Return G.MeasureString(text, font, New SizeF(Math.Max(1, width), 100000), f).Height
        End Using
    End Function

    Protected Function TextWidth(text As String, font As Font) As Single
        Using f = Format(StringAlignment.Near, StringAlignment.Near, False)
            Return G.MeasureString(text, font, New PointF(0, 0), f).Width
        End Using
    End Function

    ''' <summary>The largest font up to px whose text fits the box (wrapped when wrap).</summary>
    Protected Function FitFont(text As String, family As String, px As Single, style As FontStyle,
                               box As SizeF, wrap As Boolean) As Font
        Dim size = px
        While size > 10
            Dim f = GetFont(family, size, style)
            Dim fits As Boolean
            If wrap Then
                fits = TextHeight(text, f, box.Width) <= box.Height + 1 AndAlso LongestWord(text, f) <= box.Width
            Else
                fits = TextWidth(text, f) <= box.Width AndAlso f.GetHeight(G) <= box.Height + 1
            End If
            If fits Then Return f
            size *= 0.92F
        End While
        Return GetFont(family, 10, style)
    End Function

    Private Function LongestWord(text As String, f As Font) As Single
        Dim widest = 0.0F
        For Each word In text.Split(" "c)
            widest = Math.Max(widest, TextWidth(word, f))
        Next
        Return widest
    End Function

    Protected Sub DrawText(text As String, font As Font, color As Color, r As RectangleF,
                           align As StringAlignment, valign As StringAlignment, wrap As Boolean)
        Using f = Format(align, valign, wrap)
            Using b As New SolidBrush(color)
                G.DrawString(text, font, b, r, f)
            End Using
        End Using
    End Sub

    ''' <summary>Text fitted into r, shrinking from px when it does not fit.</summary>
    Protected Sub DrawFitted(text As String, family As String, px As Single, style As FontStyle,
                             color As Color, r As RectangleF, align As StringAlignment,
                             valign As StringAlignment, wrap As Boolean)
        Dim f = FitFont(text, family, px, style, r.Size, wrap)
        DrawText(text, f, color, r, align, valign, wrap)
    End Sub

    ' ---- controls -------------------------------------------------------------

    ''' <summary>Width a button needs for its label: text plus 4U padding on each side.</summary>
    Protected Function ButtonWidth(label As String, px As Single) As Integer
        Return CInt(TextWidth(label, GetFont(Palette.FontSemibold, px, FontStyle.Regular)) + 8 * U + 4)
    End Function

    Protected Sub DrawButton(r As Rectangle, kind As ButtonKind, label As String, px As Single,
                             action As String, Optional enabled As Boolean = True)
        Dim pressed = enabled AndAlso action IsNot Nothing AndAlso action = _pressed
        Dim fill, ink, edge As Color
        If kind = ButtonKind.Primary Then
            fill = If(pressed, Palette.Muted, Palette.Foreground)
            ink = Palette.Hero
            edge = Color.Empty
        Else
            fill = If(pressed, Palette.Border, Palette.Raised)
            ink = Palette.Foreground
            edge = Palette.Edge
        End If
        If Not enabled Then
            fill = Color.FromArgb(128, fill)
            ink = Color.FromArgb(128, ink)
            If edge <> Color.Empty Then edge = Color.FromArgb(128, edge)
        End If
        FillRounded(RectangleF.Inflate(r, -1, -1), fill, edge)
        Dim inner = RectangleF.Inflate(r, -2 * U, -U)
        DrawFitted(label, Palette.FontSemibold, px, FontStyle.Regular, ink, inner,
                   StringAlignment.Center, StringAlignment.Center, False)
        If enabled AndAlso action IsNot Nothing Then AddRegion(r, action)
    End Sub

    ''' <summary>Diagonal stripes: "off" without needing a colour (the web's hatch).</summary>
    Protected Sub Hatch(r As RectangleF)
        Dim state = G.Save()
        Using path = Rounded(r, Radius)
            G.SetClip(path)
        End Using
        Dim gap = Math.Max(9.0F, 1.6F * U)
        Using p As New Pen(Color.FromArgb(51, Palette.Foreground), Math.Max(2.0F, 0.35F * U))
            Dim x = r.Left - r.Height
            While x < r.Right
                G.DrawLine(p, x, r.Bottom, x + r.Height, r.Top)
                x += gap
            End While
        End Using
        G.Restore(state)
    End Sub

    Public Shared Function StateWord(state As LockerState) As String
        Select Case state
            Case LockerState.Available
                Return "Tersedia"
            Case LockerState.Used
                Return "Terpakai"
            Case Else
                Return "Nonaktif"
        End Select
    End Function

    ''' <summary>Big label and a small state line, centred in r.</summary>
    Protected Sub DrawCellText(r As RectangleF, label As String, labelPx As Single,
                               word As String, ink As Color)
        Dim smallPx = Sz(16, 3.6F)
        Dim inner = RectangleF.Inflate(r, -U, -U)
        Dim labelFont = FitFont(label, Palette.FontBlack, labelPx, FontStyle.Regular,
                                New SizeF(inner.Width, inner.Height * 0.62F), False)
        Dim wordFont = FitFont(word, Palette.FontSemibold, smallPx, FontStyle.Regular,
                               New SizeF(inner.Width, inner.Height * 0.36F), False)
        Dim lh = labelFont.GetHeight(G)
        Dim wh = wordFont.GetHeight(G)
        Dim gap = Math.Min(U, Math.Max(0, inner.Height - lh - wh))
        Dim top = inner.Top + (inner.Height - lh - wh - gap) / 2
        DrawText(label, labelFont, ink, New RectangleF(inner.Left, top, inner.Width, lh),
                 StringAlignment.Center, StringAlignment.Center, False)
        DrawText(word, wordFont, ink, New RectangleF(inner.Left, top + lh + gap, inner.Width, wh),
                 StringAlignment.Center, StringAlignment.Center, False)
    End Sub

    ''' <summary>A locker as on the monitor map: coloured by state, the state in words.</summary>
    Protected Sub DrawLockerCell(r As RectangleF, locker As LockerCell, labelPx As Single)
        Dim ink As Color
        Select Case locker.State
            Case LockerState.Available
                FillRounded(r, Palette.OkCell)
                ink = Palette.CellInk
            Case LockerState.Used
                FillRounded(r, Palette.UseCell)
                ink = Palette.CellInk
            Case Else
                FillRounded(r, Palette.OffCell, Palette.OffEdge)
                Hatch(r)
                ink = Palette.Foreground
        End Select
        DrawCellText(r, LockerCell.ShortLabel(locker.Label), labelPx, StateWord(locker.State), ink)
    End Sub

    Protected Sub DrawCheck(r As RectangleF, ink As Color)
        Using p As New Pen(ink, Math.Max(3.0F, r.Width / 7))
            p.StartCap = LineCap.Round
            p.EndCap = LineCap.Round
            p.LineJoin = LineJoin.Round
            G.DrawLines(p, {New PointF(r.Left + r.Width * 0.18F, r.Top + r.Height * 0.52F),
                            New PointF(r.Left + r.Width * 0.42F, r.Top + r.Height * 0.76F),
                            New PointF(r.Left + r.Width * 0.84F, r.Top + r.Height * 0.26F)})
        End Using
    End Sub

    Protected Sub DrawWarning(r As RectangleF)
        Dim pts = {New PointF(r.Left + r.Width / 2, r.Top + r.Height * 0.06F),
                   New PointF(r.Right - r.Width * 0.04F, r.Bottom - r.Height * 0.08F),
                   New PointF(r.Left + r.Width * 0.04F, r.Bottom - r.Height * 0.08F)}
        Using p As New Pen(Palette.AlertCell, Math.Max(3.0F, r.Width / 12))
            p.LineJoin = LineJoin.Round
            G.DrawPolygon(p, pts)
            p.StartCap = LineCap.Round
            p.EndCap = LineCap.Round
            Dim cx = r.Left + r.Width / 2
            G.DrawLine(p, cx, r.Top + r.Height * 0.38F, cx, r.Top + r.Height * 0.62F)
            G.DrawLine(p, cx, r.Top + r.Height * 0.76F, cx, r.Top + r.Height * 0.77F)
        End Using
    End Sub
End Class
