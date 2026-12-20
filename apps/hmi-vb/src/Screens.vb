' The screens of the HMI, laid out from the client size on every paint. Copy
' and proportions follow apps/web/app/hmi/_components/hmi-screens.tsx.
' Every tappable area is recorded as a HitRegion with an action name.

Imports System.Collections.Generic
Imports System.Drawing
Imports System.Linq

Public NotInheritable Class ScreenPainter
    Inherits Painter

    Public Const ActStore As String = "store"
    Public Const ActRetrieve As String = "retrieve"
    Public Const ActHelp As String = "help"
    Public Const ActHelpClose As String = "help-close"
    Public Const ActLogo As String = "logo"
    Public Const ActConfirm As String = "confirm"
    Public Const ActCancel As String = "cancel"
    Public Const ActSelect As String = "select:"

    Public Sub New(g As Graphics, size As Size, pressed As String)
        MyBase.New(g, size, pressed)
    End Sub

    ' Text sizes of the web's TEXT scale: max(px floor, k dvh).
    Private ReadOnly Property HeroPx As Single
        Get
            Return Sz(44, 11)
        End Get
    End Property
    Private ReadOnly Property HeadlinePx As Single
        Get
            Return Sz(40, 9)
        End Get
    End Property
    Private ReadOnly Property TitlePx As Single
        Get
            Return Sz(30, 7)
        End Get
    End Property
    Private ReadOnly Property BodyPx As Single
        Get
            Return Sz(20, 4.6F)
        End Get
    End Property
    Private ReadOnly Property SmallPx As Single
        Get
            Return Sz(16, 3.6F)
        End Get
    End Property
    ''' <summary>Height of a main button row: max(56px, 13dvh).</summary>
    Private ReadOnly Property ButtonH As Integer
        Get
            Return CInt(Sz(56, 13))
        End Get
    End Property
    Private ReadOnly Property Gap As Single
        Get
            Return 3 * U
        End Get
    End Property

    Public Sub Paint(state As HmiState, help As HelpInfo)
        G.Clear(Palette.Hero)
        Dim pad = 3 * U
        Dim barH = Sz(MinTouch, 10)
        Dim bar As New RectangleF(pad, 1.5F * U, Area.Width - 2 * pad, barH)
        Dim content = RectangleF.FromLTRB(pad, bar.Bottom + Gap, Area.Width - pad, Area.Height - pad)
        If state.HelpOpen Then
            PaintHelp(help)
            Return
        End If
        PaintTopBar(bar, state)
        Select Case state.Screen
            Case ScreenName.Home
                PaintHome(content, state.Lockers)
            Case ScreenName.Choose
                PaintChoose(content, state)
            Case ScreenName.Scan
                PaintScan(content, state)
            Case ScreenName.Result
                PaintResult(content, state.Outcome)
            Case ScreenName.Fault
                PaintFault(content, state.Message, state.Hint)
        End Select
    End Sub

    Private Sub PaintTopBar(bar As RectangleF, state As HmiState)
        Dim logoFont = GetFont(Palette.FontBlack, Sz(20, 4.6F), FontStyle.Regular)
        Dim logoW = TextWidth("LOKER", logoFont)
        DrawText("LOKER", logoFont, Palette.Foreground, New RectangleF(bar.Left, bar.Top, logoW + 4, bar.Height),
                 StringAlignment.Near, StringAlignment.Center, False)
        ' The tap target of the hidden exit gesture is larger than the word.
        AddRegion(Rectangle.Round(New RectangleF(0, 0, bar.Left + logoW + 2 * U, bar.Bottom)), ActLogo)

        Dim right = bar.Right
        If state.Screen = ScreenName.Home Then
            Dim h = CInt(Sz(MinTouch, 9))
            Dim w = ButtonWidth("Bantuan", SmallPx)
            DrawButton(New Rectangle(CInt(right - w), CInt(bar.Top + (bar.Height - h) / 2), w, h),
                       ButtonKind.Secondary, "Bantuan", SmallPx, ActHelp)
            right -= w + 2 * U
        End If
        If Not state.Online Then
            Const Label As String = "Offline, mencoba lagi"
            Dim f = GetFont(Palette.FontSemibold, SmallPx, FontStyle.Regular)
            Dim w = TextWidth(Label, f) + 5 * U
            Dim h = f.GetHeight(G) + 2 * U
            Dim pill As New RectangleF(right - w, bar.Top + (bar.Height - h) / 2, w, h)
            Using path = Rounded(pill, h / 2)
                Using b As New SolidBrush(Palette.WarnCell)
                    G.FillPath(b, path)
                End Using
            End Using
            DrawText(Label, f, Palette.CellInk, pill, StringAlignment.Center, StringAlignment.Center, False)
        End If
    End Sub

    ' ---- Home -----------------------------------------------------------------

    Private Sub PaintHome(content As RectangleF, lockers As IList(Of LockerCell))
        Dim choiceH = (content.Height - Gap) * 1.45F / 2.45F
        Dim half = (content.Width - Gap) / 2
        BigChoice(New RectangleF(content.Left, content.Top, half, choiceH), "Simpan", "Taruh barang", ActStore)
        BigChoice(New RectangleF(content.Left + half + Gap, content.Top, half, choiceH), "Ambil", "Ambil barang", ActRetrieve)
        Dim row = RectangleF.FromLTRB(content.Left, content.Top + choiceH + Gap, content.Right, content.Bottom)
        If lockers.Count = 0 Then
            DrawText("Belum ada loker.", GetFont(Palette.FontBody, BodyPx, FontStyle.Regular), Palette.Muted, row,
                     StringAlignment.Near, StringAlignment.Center, False)
            Return
        End If
        Dim cellGap = 2 * U
        Dim n = Math.Min(lockers.Count, ApiClient.MaxLockers)
        Dim w = (row.Width - cellGap * (n - 1)) / n
        For i = 0 To n - 1
            DrawLockerCell(New RectangleF(row.Left + i * (w + cellGap), row.Top, w, row.Height), lockers(i), Sz(28, 7))
        Next
    End Sub

    Private Sub BigChoice(r As RectangleF, title As String, subtitle As String, action As String)
        Dim box = Rectangle.Round(r)
        Dim pressed = action = PressedAction
        FillRounded(r, If(pressed, Palette.Muted, Palette.Foreground))
        Dim inner = RectangleF.Inflate(r, -2 * U, -2 * U)
        Dim titleFont = FitFont(title, Palette.FontBlack, HeroPx, FontStyle.Regular,
                                New SizeF(inner.Width, inner.Height * 0.6F), False)
        Dim subFont = FitFont(subtitle, Palette.FontSemibold, BodyPx, FontStyle.Regular,
                              New SizeF(inner.Width, inner.Height * 0.35F), False)
        Dim th = titleFont.GetHeight(G)
        Dim sh = subFont.GetHeight(G)
        Dim top = inner.Top + (inner.Height - th - sh - 1.5F * U) / 2
        DrawText(title, titleFont, Palette.Hero, New RectangleF(inner.Left, top, inner.Width, th),
                 StringAlignment.Center, StringAlignment.Center, False)
        DrawText(subtitle, subFont, Palette.Hero, New RectangleF(inner.Left, top + th + 1.5F * U, inner.Width, sh),
                 StringAlignment.Center, StringAlignment.Center, False)
        AddRegion(box, action)
    End Sub

    ' ---- Choose ---------------------------------------------------------------

    Private Sub PaintChoose(content As RectangleF, state As HmiState)
        Dim selected = state.FindLocker(state.SelectedId)
        If state.Available().Count = 0 OrElse selected Is Nothing Then
            PaintAllUsed(content)
            Return
        End If
        Dim headFont = GetFont(Palette.FontBody, HeadlinePx, FontStyle.Bold)
        Dim headW = TextWidth("Pilih loker", headFont)
        Dim headH = headFont.GetHeight(G)
        DrawText("Pilih loker", headFont, Palette.Foreground, New RectangleF(content.Left, content.Top, headW + 4, headH),
                 StringAlignment.Near, StringAlignment.Center, False)
        Dim hasNotice = Not String.IsNullOrEmpty(state.Notice)
        Dim note = If(hasNotice, state.Notice, "Satu sudah dipilihkan. Ketuk yang lain untuk ganti.")
        Dim noteBox = RectangleF.FromLTRB(content.Left + headW + 2 * U, content.Top, content.Right, content.Top + headH)
        DrawFitted(note, If(hasNotice, Palette.FontSemibold, Palette.FontBody), SmallPx, FontStyle.Regular,
                   If(hasNotice, Palette.AlertCell, Palette.Muted), noteBox, StringAlignment.Far, StringAlignment.Center, True)

        Dim buttonsTop = content.Bottom - ButtonH
        Dim grid = RectangleF.FromLTRB(content.Left + U, content.Top + headH + Gap, content.Right - U, buttonsTop - Gap)
        PaintChoiceGrid(grid, state.Lockers, state.SelectedId)

        Dim cancelW = ButtonWidth("Batal", BodyPx)
        DrawButton(New Rectangle(CInt(content.Left), CInt(buttonsTop), cancelW, ButtonH),
                   ButtonKind.Secondary, "Batal", BodyPx, ActCancel)
        Dim goLeft = CInt(content.Left + cancelW + Gap)
        DrawButton(New Rectangle(goLeft, CInt(buttonsTop), CInt(content.Right) - goLeft, ButtonH),
                   ButtonKind.Primary, "Lanjut dengan " & LockerCell.ShortLabel(selected.Label), BodyPx, ActConfirm)
    End Sub

    Private Sub PaintChoiceGrid(grid As RectangleF, lockers As IList(Of LockerCell), selectedId As String)
        Dim cols = Math.Max(1, Math.Min(lockers.Count, 3))
        Dim rows = CInt(Math.Ceiling(lockers.Count / cols))
        Dim cellGap = 2.5F * U
        Dim w = (grid.Width - cellGap * (cols - 1)) / cols
        Dim h = (grid.Height - cellGap * (rows - 1)) / Math.Max(1, rows)
        Dim ring = Sz(4, 0.9F)
        Dim offset = Sz(3, 0.7F)
        For i = 0 To lockers.Count - 1
            Dim locker = lockers(i)
            Dim r As New RectangleF(grid.Left + (i Mod cols) * (w + cellGap), grid.Top + (i \ cols) * (h + cellGap), w, h)
            Dim isSelected = locker.Id = selectedId
            If isSelected Then r = RectangleF.Inflate(r, -(ring + offset), -(ring + offset))
            ChoiceCell(r, locker, isSelected, ring, offset)
        Next
    End Sub

    Private Sub ChoiceCell(r As RectangleF, locker As LockerCell, isSelected As Boolean, ring As Single, offset As Single)
        Dim choosable = locker.State = LockerState.Available
        Dim label = LockerCell.ShortLabel(locker.Label)
        If choosable Then
            FillRounded(r, Palette.OkCell)
            DrawCellText(r, label, Sz(32, 8.5F), If(isSelected, "Dipilih", StateWord(locker.State)), Palette.CellInk)
            AddRegion(Rectangle.Round(r), ActSelect & locker.Id)
        Else
            FillRounded(r, Palette.OffCell, Palette.OffEdge)
            Hatch(r)
            DrawCellText(r, label, Sz(32, 8.5F), StateWord(locker.State), Palette.Foreground)
        End If
        If Not isSelected Then Return
        Dim outer = RectangleF.Inflate(r, offset + ring / 2, offset + ring / 2)
        Using path = Rounded(outer, Radius + offset)
            Using p As New Pen(Palette.Foreground, ring)
                G.DrawPath(p, path)
            End Using
        End Using
        Dim icon = Sz(22, 5)
        DrawCheck(New RectangleF(r.Right - icon - 1.5F * U, r.Top + 1.5F * U, icon, icon), Palette.CellInk)
    End Sub

    Private Sub PaintAllUsed(content As RectangleF)
        Dim headFont = FitFont("Semua loker sedang dipakai", Palette.FontBody, HeadlinePx, FontStyle.Bold,
                               New SizeF(content.Width, content.Height / 2), True)
        Dim bodyFont = GetFont(Palette.FontBody, BodyPx, FontStyle.Regular)
        Dim hh = TextHeight("Semua loker sedang dipakai", headFont, content.Width)
        Dim bh = bodyFont.GetHeight(G)
        Dim total = hh + Gap + bh + Gap + ButtonH
        Dim y = content.Top + (content.Height - total) / 2
        DrawText("Semua loker sedang dipakai", headFont, Palette.Foreground, New RectangleF(content.Left, y, content.Width, hh),
                 StringAlignment.Center, StringAlignment.Center, True)
        y += hh + Gap
        DrawText("Coba lagi nanti.", bodyFont, Palette.Muted, New RectangleF(content.Left, y, content.Width, bh),
                 StringAlignment.Center, StringAlignment.Center, False)
        y += bh + Gap
        Dim w = ButtonWidth("Kembali", BodyPx)
        DrawButton(New Rectangle(CInt(content.Left + (content.Width - w) / 2), CInt(y), w, ButtonH),
                   ButtonKind.Secondary, "Kembali", BodyPx, ActCancel)
    End Sub

    ' ---- Scan, Result, Fault --------------------------------------------------

    ''' <summary>A big ok-cell block with a caption over a locker label.</summary>
    Private Sub LockerBlock(r As RectangleF, caption As String, label As String, labelPx As Single)
        FillRounded(r, Palette.OkCell)
        Dim inner = RectangleF.Inflate(r, -2 * U, -2 * U)
        Dim capFont = FitFont(caption, Palette.FontSemibold, BodyPx, FontStyle.Regular,
                              New SizeF(inner.Width, inner.Height * 0.25F), False)
        Dim labelFont = FitFont(label, Palette.FontBlack, labelPx, FontStyle.Regular,
                                New SizeF(inner.Width, inner.Height * 0.7F), False)
        Dim ch = capFont.GetHeight(G)
        Dim lh = labelFont.GetHeight(G)
        Dim top = inner.Top + (inner.Height - ch - lh) / 2
        DrawText(caption, capFont, Palette.CellInk, New RectangleF(inner.Left, top, inner.Width, ch),
                 StringAlignment.Center, StringAlignment.Center, False)
        DrawText(label, labelFont, Palette.CellInk, New RectangleF(inner.Left, top + ch, inner.Width, lh),
                 StringAlignment.Center, StringAlignment.Center, False)
    End Sub

    Private Sub PaintScan(content As RectangleF, state As HmiState)
        Dim column = content
        If state.Intent = ScanIntent.Store AndAlso state.LockerLabel IsNot Nothing Then
            Dim w = content.Width * 0.38F
            LockerBlock(New RectangleF(content.Left, content.Top, w, content.Height), "Loker pilihan",
                        LockerCell.ShortLabel(state.LockerLabel), Math.Min(24 * U, 0.15F * Area.Width))
            column = RectangleF.FromLTRB(content.Left + w + Gap, content.Top, content.Right, content.Bottom)
        End If
        Dim status As String
        If state.Pending Then
            status = "Memeriksa..."
        ElseIf state.Intent = ScanIntent.Store Then
            status = "Dekatkan barcode ke pemindai. Loker akan terbuka."
        Else
            status = "Dekatkan barcode ke pemindai. Loker kamu akan terbuka."
        End If
        TextColumn(column, Nothing, "Scan barcode kamu", status, "Batal", ButtonKind.Secondary, ActCancel,
                   Nothing, Not state.Pending)
    End Sub

    Private Sub PaintResult(content As RectangleF, outcome As ScanOutcome)
        Dim w = content.Width * 0.42F
        Dim block As New RectangleF(content.Right - w, content.Top, w, content.Height)
        LockerBlock(block, "Loker", LockerCell.ShortLabel(outcome.LockerLabel), Math.Min(30 * U, 0.17F * Area.Width))
        Dim greeting = If(outcome.FirstName.Length > 0, "Halo " & outcome.FirstName & ".", "Halo.")
        Dim column = RectangleF.FromLTRB(content.Left, content.Top, block.Left - Gap, content.Bottom)
        TextColumn(column, greeting, outcome.Instruction, Nothing, "Selesai", ButtonKind.Secondary, ActCancel, Nothing, True)
    End Sub

    Private Sub PaintFault(content As RectangleF, message As String, hint As String)
        TextColumn(content, Nothing, message, hint, "Kembali", ButtonKind.Primary, ActCancel, "Bantuan", True,
                   Sz(MinTouch, 11))
    End Sub

    ''' <summary>
    ''' A vertically centred column: optional warning icon, optional lead line
    ''' (title size), the headline, an optional muted line and a button row.
    ''' Fonts shrink together until the column fits.
    ''' </summary>
    Private Sub TextColumn(r As RectangleF, lead As String, headline As String, detail As String,
                           buttonLabel As String, kind As ButtonKind, action As String,
                           helpLabel As String, enabled As Boolean, Optional icon As Single = 0)
        Dim scale = 1.0F
        Dim leadF, headF, detailF As Font
        Dim total As Single
        Do
            leadF = GetFont(Palette.FontBody, TitlePx * scale, FontStyle.Regular)
            headF = GetFont(Palette.FontBody, HeadlinePx * scale, FontStyle.Bold)
            detailF = GetFont(Palette.FontBody, BodyPx * scale, FontStyle.Regular)
            total = ButtonH + TextHeight(headline, headF, r.Width)
            If lead IsNot Nothing Then total += TextHeight(lead, leadF, r.Width) + Gap
            If Not String.IsNullOrEmpty(detail) Then total += TextHeight(detail, detailF, r.Width) + Gap
            total += Gap
            If icon > 0 Then total += icon * scale + Gap
            If total <= r.Height OrElse scale < 0.45F Then Exit Do
            scale *= 0.92F
        Loop
        Dim y = r.Top + Math.Max(0, (r.Height - total) / 2)
        If icon > 0 Then
            DrawWarning(New RectangleF(r.Left, y, icon * scale, icon * scale))
            y += icon * scale + Gap
        End If
        If lead IsNot Nothing Then y = Paragraph(lead, leadF, Palette.Foreground, r, y) + Gap
        y = Paragraph(headline, headF, Palette.Foreground, r, y) + Gap
        If Not String.IsNullOrEmpty(detail) Then y = Paragraph(detail, detailF, Palette.Muted, r, y) + Gap
        Dim w = ButtonWidth(buttonLabel, BodyPx)
        DrawButton(New Rectangle(CInt(r.Left), CInt(y), w, ButtonH), kind, buttonLabel, BodyPx, action, enabled)
        If helpLabel IsNot Nothing Then
            Dim hw = ButtonWidth(helpLabel, BodyPx)
            DrawButton(New Rectangle(CInt(r.Left + w + Gap), CInt(y), hw, ButtonH), ButtonKind.Secondary,
                       helpLabel, BodyPx, ActHelp)
        End If
    End Sub

    ''' <summary>Draws wrapped text at y; returns its bottom.</summary>
    Private Function Paragraph(text As String, f As Font, color As Color, r As RectangleF, y As Single) As Single
        Dim h = TextHeight(text, f, r.Width)
        DrawText(text, f, color, New RectangleF(r.Left, y, r.Width, h + 2), StringAlignment.Near, StringAlignment.Near, True)
        Return y + h
    End Function

    ' ---- Help overlay -----------------------------------------------------------

    Private Sub PaintHelp(help As HelpInfo)
        Dim pad = 4 * U
        Dim tutupW = ButtonWidth("Tutup", BodyPx)
        DrawButton(New Rectangle(CInt(Area.Width - pad - tutupW), CInt(pad), tutupW, ButtonH),
                   ButtonKind.Primary, "Tutup", BodyPx, ActHelpClose)
        Dim titleBox As New RectangleF(pad, pad, Area.Width - 3 * pad - tutupW, ButtonH)
        DrawFitted(help.Title, Palette.FontBody, HeadlinePx, FontStyle.Bold, Palette.Foreground, titleBox,
                   StringAlignment.Near, StringAlignment.Center, True)
        Dim body = RectangleF.FromLTRB(pad, pad + ButtonH + Gap, Area.Width - pad, Area.Height - pad)
        Dim scale = 1.0F
        While Not HelpLines(help, body, scale, False) AndAlso scale > 0.4F
            scale *= 0.9F
        End While
        HelpLines(help, body, scale, True)
    End Sub

    ''' <summary>Lays out (and when draw, paints) the help lines; False when they overflow.</summary>
    Private Function HelpLines(help As HelpInfo, body As RectangleF, scale As Single, draw As Boolean) As Boolean
        Dim labelF = GetFont(Palette.FontBody, BodyPx * scale, FontStyle.Regular)
        Dim valueF = GetFont(Palette.FontSemibold, BodyPx * scale, FontStyle.Regular)
        Dim largeF = GetFont(Palette.FontBody, Sz(36, 8.5F) * scale, FontStyle.Bold)
        Dim labelled = help.Lines.Where(Function(l) l.Label.Length > 0).ToList()
        Dim plain = help.Lines.Where(Function(l) l.Label.Length = 0).ToList()
        Dim labelW = 0.0F
        For Each line In labelled
            labelW = Math.Max(labelW, TextWidth(line.Label, labelF))
        Next
        Dim colGap = 4 * U
        Dim valueX = body.Left + labelW + colGap
        Dim valueW = body.Right - valueX
        Dim rowGap = 2 * U
        Dim y = body.Top
        For Each line In labelled
            Dim f = If(line.Large, largeF, valueF)
            Dim h = Math.Max(TextHeight(line.Value, f, valueW), labelF.GetHeight(G))
            If draw Then
                ' Baselines roughly aligned: the label sits at the bottom of a large value's first line.
                Dim labelTop = y + Math.Max(0, f.GetHeight(G) - labelF.GetHeight(G)) * 0.75F
                DrawText(line.Label, labelF, Palette.Muted, New RectangleF(body.Left, labelTop, labelW + 2, labelF.GetHeight(G)),
                         StringAlignment.Near, StringAlignment.Near, False)
                DrawText(line.Value, f, Palette.Foreground, New RectangleF(valueX, y, valueW, h + 2),
                         StringAlignment.Near, StringAlignment.Near, True)
            End If
            y += h + rowGap
        Next
        For Each line In plain
            Dim h = TextHeight(line.Value, valueF, body.Width)
            If draw Then
                DrawText(line.Value, valueF, Palette.Foreground, New RectangleF(body.Left, y, body.Width, h + 2),
                         StringAlignment.Near, StringAlignment.Near, True)
            End If
            y += h + rowGap
        Next
        Return y - rowGap <= body.Bottom
    End Function
End Class
