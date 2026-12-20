' The one window of the HMI. It owns no rules: it feeds taps, scans, timer
' ticks and API answers to HmiFlow and paints whatever state comes back.

Imports System.Collections.Generic
Imports System.Diagnostics
Imports System.Drawing
Imports System.Threading.Tasks
Imports System.Windows.Forms

Public NotInheritable Class MainForm
    Inherits Form

    Private Const TickMs As Integer = 250
    ''' <summary>Extra wait past the HTTP timeout before a scan counts as unanswered.</summary>
    Private Const ScanGraceMs As Integer = 3000

    Private ReadOnly _config As AppConfig
    Private ReadOnly _api As ApiClient
    Private ReadOnly _clock As Stopwatch = Stopwatch.StartNew()
    Private ReadOnly _flow As HmiFlow
    Private ReadOnly _scan As New ScanBuffer()
    Private ReadOnly _gesture As New TapGesture()
    Private ReadOnly _timer As New Timer()
    Private _help As HelpInfo = HelpInfo.Fallback()
    Private _regions As New List(Of HitRegion)()
    Private _pressed As String
    Private _lastScreen As ScreenName = ScreenName.Home
    Private _polling As Boolean
    ''' <summary>Bumped whenever a scan may change the lockers; older poll results are dropped.</summary>
    Private _pollGeneration As Integer
    Private _scanToken As Integer
    Private _exitRequested As Boolean
    Private _lastPoll As Long = -FlowTimings.PollMs
    Private _lastHelpPoll As Long = -FlowTimings.HelpPollMs

    Public Sub New(config As AppConfig)
        _config = config
        _api = New ApiClient(config.Server)
        Dim rng As New Random()
        _flow = New HmiFlow(Function() _clock.ElapsedMilliseconds, Function(max) rng.Next(max))
        AddHandler _flow.StateChanged, AddressOf OnStateChanged

        Text = "Loker HMI"
        BackColor = Palette.Hero
        KeyPreview = True
        DoubleBuffered = True
        SetStyle(ControlStyles.AllPaintingInWmPaint Or ControlStyles.UserPaint Or
                 ControlStyles.OptimizedDoubleBuffer Or ControlStyles.ResizeRedraw, True)
        If config.Windowed.HasValue Then
            FormBorderStyle = FormBorderStyle.FixedSingle
            MaximizeBox = False
            StartPosition = FormStartPosition.CenterScreen
            ClientSize = config.Windowed.Value
        Else
            FormBorderStyle = FormBorderStyle.None
            StartPosition = FormStartPosition.Manual
            Bounds = Screen.PrimaryScreen.Bounds
            TopMost = True
            ShowInTaskbar = False
        End If

        _timer.Interval = TickMs
        AddHandler _timer.Tick, AddressOf OnTick
    End Sub

    Protected Overrides Sub OnShown(e As EventArgs)
        MyBase.OnShown(e)
        If _config.HideCursor Then Cursor.Hide()
        Activate()
        _timer.Start()
        OnTick(Me, EventArgs.Empty)
    End Sub

    Protected Overrides Sub OnFormClosed(e As FormClosedEventArgs)
        _timer.Stop()
        MyBase.OnFormClosed(e)
    End Sub

    ''' <summary>Called by the crash handler: an error screen that returns home by itself.</summary>
    Public Sub ShowFault()
        _pressed = Nothing
        _flow.Fault("Terjadi gangguan pada layar ini", "Layar kembali ke awal sebentar lagi.")
    End Sub

    Private Sub OnStateChanged(sender As Object, e As EventArgs)
        Dim screenNow = _flow.State.Screen
        If screenNow <> _lastScreen Then
            _scan.Reset()
            _pressed = Nothing
            _lastScreen = screenNow
        End If
        Invalidate()
    End Sub

    ' ---- painting --------------------------------------------------------------

    Protected Overrides Sub OnPaint(e As PaintEventArgs)
        Try
            Dim painter As New ScreenPainter(e.Graphics, ClientSize, _pressed)
            painter.Paint(_flow.State, _help)
            _regions = painter.Regions
        Catch ex As Exception
            ' Never rethrow from paint: the crash screen would paint again and loop.
            CrashLog.Write(ex)
            e.Graphics.Clear(Palette.Hero)
            _regions = New List(Of HitRegion)()
        End Try
    End Sub

    ' ---- taps -----------------------------------------------------------------

    Private Function HitAt(p As Point) As String
        For i = _regions.Count - 1 To 0 Step -1
            If _regions(i).Bounds.Contains(p) Then Return _regions(i).Action
        Next
        Return Nothing
    End Function

    Protected Overrides Sub OnMouseDown(e As MouseEventArgs)
        MyBase.OnMouseDown(e)
        If e.Button <> MouseButtons.Left Then Return
        _pressed = HitAt(e.Location)
        If _pressed IsNot Nothing Then Invalidate()
    End Sub

    Protected Overrides Sub OnMouseUp(e As MouseEventArgs)
        MyBase.OnMouseUp(e)
        If e.Button <> MouseButtons.Left Then Return
        Dim action = HitAt(e.Location)
        Dim pressed = _pressed
        _pressed = Nothing
        Invalidate()
        If action IsNot Nothing AndAlso action = pressed Then Execute(action)
    End Sub

    Private Sub Execute(action As String)
        Select Case action
            Case ScreenPainter.ActStore
                _flow.Store()
            Case ScreenPainter.ActRetrieve
                _flow.Retrieve()
            Case ScreenPainter.ActHelp
                _flow.OpenHelp()
            Case ScreenPainter.ActHelpClose
                _flow.CloseHelp()
            Case ScreenPainter.ActConfirm
                _flow.Confirm()
            Case ScreenPainter.ActCancel
                _flow.Cancel()
            Case ScreenPainter.ActLogo
                If _gesture.Tap(_clock.ElapsedMilliseconds) Then RequestExit()
            Case Else
                If action.StartsWith(ScreenPainter.ActSelect, StringComparison.Ordinal) Then
                    _flow.SelectLocker(action.Substring(ScreenPainter.ActSelect.Length))
                End If
        End Select
    End Sub

    ' ---- keyboard and scanner ----------------------------------------------------

    Private Function Scanning() As Boolean
        Dim s = _flow.State
        Return s.Screen = ScreenName.Scan AndAlso Not s.Pending AndAlso Not s.HelpOpen
    End Function

    Protected Overrides Function ProcessCmdKey(ByRef msg As Message, keyData As Keys) As Boolean
        If keyData = (Keys.Control Or Keys.Shift Or Keys.Q) Then
            RequestExit()
            Return True
        End If
        Select Case keyData
            Case Keys.Enter
                Dim code = _scan.Submit(_clock.ElapsedMilliseconds)
                If code IsNot Nothing AndAlso Scanning() Then StartScan(code)
                Return True
            Case Keys.Escape
                ' Cancels the scan prompt; elsewhere it acts like Batal/Kembali.
                If _flow.State.HelpOpen Then
                    _flow.CloseHelp()
                Else
                    _flow.Cancel()
                End If
                Return True
        End Select
        Return MyBase.ProcessCmdKey(msg, keyData)
    End Function

    Protected Overrides Sub OnKeyPress(e As KeyPressEventArgs)
        e.Handled = True
        If Scanning() Then
            _scan.Feed(e.KeyChar, _clock.ElapsedMilliseconds)
        Else
            _scan.Reset()
        End If
    End Sub

    Private Async Sub StartScan(code As String)
        Dim s = _flow.State
        Dim intent = s.Intent
        Dim lockerId = s.LockerId
        If Not _flow.Submit() Then Return
        _scanToken += 1
        _pollGeneration += 1
        Dim token = _scanToken
        Dim reply As ScanReply
        Try
            ' HttpWebRequest timeouts do not cover every stall (DNS, a slow
            ' drip), so the wait has its own hard deadline.
            Dim work = Task.Run(Function() _api.Scan(code, intent, lockerId))
            Dim first = Await Task.WhenAny(work, Task.Delay(ApiClient.ScanTimeoutMs + ScanGraceMs))
            reply = If(first Is work, work.Result, ScanReply.NoAnswer())
        Catch ex As Exception
            CrashLog.Write(ex)
            reply = ScanReply.NoAnswer()
        End Try
        ' A reply for an abandoned request must not complete a later scan.
        If token <> _scanToken Then Return
        _pollGeneration += 1
        _flow.Reply(reply)
        _polling = False
        PollLockers()
    End Sub

    ' ---- timers and polling -------------------------------------------------------

    Private Sub OnTick(sender As Object, e As EventArgs)
        _flow.Tick()
        Dim now = _clock.ElapsedMilliseconds
        If now - _lastPoll >= FlowTimings.PollMs Then PollLockers()
        If now - _lastHelpPoll >= FlowTimings.HelpPollMs Then PollHelp()
        ' A notification or dialog may take focus; the scanner types into whatever has it.
        If Not _config.Windowed.HasValue AndAlso Not ContainsFocus Then Activate()
    End Sub

    Protected Overrides Sub OnFormClosing(e As FormClosingEventArgs)
        ' Alt+F4 must not end the kiosk; only the staff gesture or Ctrl+Shift+Q does.
        If e.CloseReason = CloseReason.UserClosing AndAlso Not _exitRequested AndAlso
           Not _config.Windowed.HasValue Then e.Cancel = True
        MyBase.OnFormClosing(e)
    End Sub

    Private Sub RequestExit()
        _exitRequested = True
        Close()
    End Sub

    Private Async Sub PollLockers()
        If _polling Then Return
        _polling = True
        _lastPoll = _clock.ElapsedMilliseconds
        Dim generation = _pollGeneration
        Try
            Dim result = Await Task.Run(Function() _api.GetLockers())
            If generation <> _pollGeneration Then
                ' Started before a scan changed the lockers: the data may be stale.
            ElseIf result Is Nothing Then
                _flow.Offline()
            Else
                _flow.Lockers(result.Lockers)
                If result.Help IsNot Nothing Then SetHelp(result.Help)
            End If
        Catch ex As Exception
            CrashLog.Write(ex)
            _flow.Offline()
        Finally
            _polling = False
            _lastPoll = _clock.ElapsedMilliseconds
        End Try
    End Sub

    Private Async Sub PollHelp()
        _lastHelpPoll = _clock.ElapsedMilliseconds
        Try
            Dim help = Await Task.Run(Function() _api.GetHelp())
            ' The last known texts stay when the server is unreachable.
            If help IsNot Nothing Then SetHelp(help)
        Catch ex As Exception
            CrashLog.Write(ex)
        End Try
    End Sub

    Private Sub SetHelp(help As HelpInfo)
        _help = help
        If _flow.State.HelpOpen Then Invalidate()
    End Sub
End Class
