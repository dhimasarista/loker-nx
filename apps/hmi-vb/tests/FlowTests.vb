' Console tests of the UI-free parts: HmiFlow, ScanBuffer, TapGesture,
' AppConfig and the JSON parsers. Run with tests\run-tests.cmd.

Imports System.Collections.Generic
Imports System.Linq

Public Module FlowTests
    Private _now As Long
    Private _pick As Integer
    Private _failures As Integer
    Private _count As Integer

    Private Function Clock() As Long
        Return _now
    End Function

    Private Function Pick(max As Integer) As Integer
        Return _pick
    End Function

    Private Function NewFlow(ParamArray cells As LockerCell()) As HmiFlow
        _now = 1000
        _pick = 0
        Dim flow As New HmiFlow(AddressOf Clock, AddressOf Pick)
        flow.Lockers(cells)
        Return flow
    End Function

    Private Function Cell(id As String, state As LockerState) As LockerCell
        Return New LockerCell(id, "Loker " & id, state)
    End Function

    Private Function SixLockers() As LockerCell()
        Return {Cell("A01", LockerState.Used), Cell("A02", LockerState.Available),
                Cell("A03", LockerState.Available), Cell("A04", LockerState.Disabled),
                Cell("A05", LockerState.Available), Cell("A06", LockerState.Used)}
    End Function

    Private Sub Check(condition As Boolean, what As String)
        _count += 1
        If condition Then Return
        _failures += 1
        Console.WriteLine("  FAIL: " & what)
    End Sub

    Private Sub Test(name As String, body As Action)
        Console.WriteLine(name)
        Try
            body()
        Catch ex As Exception
            _failures += 1
            Console.WriteLine("  ERROR: " & ex.ToString())
        End Try
    End Sub

    Private Function Taken() As ScanReply
        Return ScanReply.Failure("conflict", "Loker itu baru saja dipakai orang lain. Pilih loker lain.", Nothing, False)
    End Function

    Private Function Assigned() As ScanReply
        Return ScanReply.Success(New ScanOutcome("assign", "A03", "Loker A03", "Budi", "Taruh barangmu, lalu tutup pintu."))
    End Function

    Public Function Main() As Integer
        Test("home -> choose preselects a free locker with the injected random", Sub()
            Dim flow = NewFlow(SixLockers())
            _pick = 1
            flow.Store()
            Check(flow.State.Screen = ScreenName.Choose, "screen is Choose")
            Check(flow.State.SelectedId = "A03", "second free locker picked (A03), got " & flow.State.SelectedId)
        End Sub)

        Test("random out of range is clamped", Sub()
            Dim flow = NewFlow(SixLockers())
            _pick = 99
            flow.Store()
            Check(flow.State.SelectedId = "A05", "clamped to the last free locker")
        End Sub)

        Test("select only accepts available lockers, confirm goes to scan", Sub()
            Dim flow = NewFlow(SixLockers())
            flow.Store()
            flow.SelectLocker("A01")
            Check(flow.State.SelectedId = "A02", "used locker A01 not selectable")
            flow.SelectLocker("A04")
            Check(flow.State.SelectedId = "A02", "disabled locker A04 not selectable")
            flow.SelectLocker("A05")
            Check(flow.State.SelectedId = "A05", "available A05 selected")
            flow.Confirm()
            Check(flow.State.Screen = ScreenName.Scan, "screen is Scan")
            Check(flow.State.Intent = ScanIntent.Store, "intent store")
            Check(flow.State.LockerId = "A05" AndAlso flow.State.LockerLabel = "Loker A05", "chosen locker carried")
        End Sub)

        Test("all used: choose has no selection and confirm does nothing", Sub()
            Dim flow = NewFlow(Cell("A01", LockerState.Used), Cell("A02", LockerState.Disabled))
            flow.Store()
            Check(flow.State.Screen = ScreenName.Choose AndAlso flow.State.SelectedId Is Nothing, "no selection")
            flow.Confirm()
            Check(flow.State.Screen = ScreenName.Choose, "still Choose")
            flow.Cancel()
            Check(flow.State.Screen = ScreenName.Home, "Kembali goes home")
        End Sub)

        Test("poll keeps a still-free choice and re-picks a taken one", Sub()
            Dim flow = NewFlow(SixLockers())
            flow.Store()
            flow.SelectLocker("A05")
            flow.Lockers(SixLockers())
            Check(flow.State.SelectedId = "A05", "kept A05")
            Dim changed = SixLockers().Select(Function(l) If(l.Id = "A05", l.WithState(LockerState.Used), l)).ToArray()
            flow.Lockers(changed)
            Check(flow.State.SelectedId = "A02", "re-picked A02, got " & flow.State.SelectedId)
        End Sub)

        Test("retrieve goes straight to scan without a locker", Sub()
            Dim flow = NewFlow(SixLockers())
            flow.Retrieve()
            Check(flow.State.Screen = ScreenName.Scan AndAlso flow.State.Intent = ScanIntent.Retrieve, "scan retrieve")
            Check(flow.State.LockerId Is Nothing, "no locker")
        End Sub)

        Test("idle timers: scan 15 s, choose 30 s, result 8 s, home never", Sub()
            Dim flow = NewFlow(SixLockers())
            flow.Retrieve()
            _now += 14999 : flow.Tick()
            Check(flow.State.Screen = ScreenName.Scan, "scan still at 14.999 s")
            _now += 1 : flow.Tick()
            Check(flow.State.Screen = ScreenName.Home, "home at 15 s")
            flow.Store()
            _now += 29999 : flow.Tick()
            Check(flow.State.Screen = ScreenName.Choose, "choose still at 29.999 s")
            _now += 1 : flow.Tick()
            Check(flow.State.Screen = ScreenName.Home, "home at 30 s")
            _now += 600000 : flow.Tick()
            Check(flow.State.Screen = ScreenName.Home, "home stays")
            flow.Retrieve()
            flow.Submit()
            flow.Reply(Assigned())
            Check(flow.State.Screen = ScreenName.Result, "result shown")
            _now += 7999 : flow.Tick()
            Check(flow.State.Screen = ScreenName.Result, "result still at 7.999 s")
            _now += 1 : flow.Tick()
            Check(flow.State.Screen = ScreenName.Home, "home at 8 s")
        End Sub)

        Test("a pending scan never times out and cannot be cancelled", Sub()
            Dim flow = NewFlow(SixLockers())
            flow.Retrieve()
            Check(flow.Submit(), "submit accepted")
            Check(Not flow.Submit(), "second submit refused while pending")
            _now += 60000 : flow.Tick()
            Check(flow.State.Screen = ScreenName.Scan AndAlso flow.State.Pending, "still pending")
            flow.Cancel()
            Check(flow.State.Screen = ScreenName.Scan, "cancel ignored while pending")
        End Sub)

        Test("a reply without a pending scan is ignored", Sub()
            Dim flow = NewFlow(SixLockers())
            flow.Retrieve()
            flow.Reply(Assigned())
            Check(flow.State.Screen = ScreenName.Scan, "ignored")
        End Sub)

        Test("success shows the outcome", Sub()
            Dim flow = NewFlow(SixLockers())
            flow.Store() : flow.SelectLocker("A03") : flow.Confirm()
            flow.Submit()
            flow.Reply(Assigned())
            Check(flow.State.Screen = ScreenName.Result, "result")
            Check(flow.State.Outcome.FirstName = "Budi", "first name")
        End Sub)

        Test("taken locker on store returns to choose with a notice and greys it", Sub()
            Dim flow = NewFlow(SixLockers())
            flow.Store() : flow.SelectLocker("A02") : flow.Confirm()
            flow.Submit()
            flow.Reply(Taken())
            Check(flow.State.Screen = ScreenName.Choose, "back to choose")
            Check(flow.State.Notice.StartsWith(ScanReply.TakenPrefix), "notice shown")
            Check(flow.State.FindLocker("A02").State = LockerState.Used, "A02 greyed")
            Check(flow.State.SelectedId = "A03", "new pick is A03, got " & flow.State.SelectedId)
        End Sub)

        Test("chooseAgain flag also routes back to choose", Sub()
            Dim flow = NewFlow(SixLockers())
            flow.Store() : flow.Confirm()
            flow.Submit()
            flow.Reply(ScanReply.Failure("conflict", "Pesan lain", Nothing, True))
            Check(flow.State.Screen = ScreenName.Choose, "back to choose")
        End Sub)

        Test("other failures show the error screen with message and hint", Sub()
            Dim flow = NewFlow(SixLockers())
            flow.Retrieve()
            flow.Submit()
            flow.Reply(ScanReply.Failure("not_found", "Barcode tidak dikenal", "Pakai barcode dari akun kamu.", False))
            Check(flow.State.Screen = ScreenName.Fault, "error screen")
            Check(flow.State.Message = "Barcode tidak dikenal", "message as-is")
            Check(flow.State.Hint = "Pakai barcode dari akun kamu.", "hint")
            flow.Cancel()
            Check(flow.State.Screen = ScreenName.Home, "Kembali goes home")
        End Sub)

        Test("offline: poll failure flags offline, next poll recovers, scan shows offline message", Sub()
            Dim flow = NewFlow(SixLockers())
            flow.Offline()
            Check(Not flow.State.Online, "offline")
            flow.Retrieve()
            Check(flow.State.Screen = ScreenName.Scan, "buttons still work offline")
            flow.Submit()
            flow.Reply(ScanReply.Offline())
            Check(flow.State.Screen = ScreenName.Fault, "error screen")
            Check(flow.State.Message = "Perangkat loker sedang offline, coba lagi sebentar lagi", "offline message")
            flow.Lockers(SixLockers())
            Check(flow.State.Online, "recovered")
        End Sub)

        Test("taken message on retrieve is a plain error", Sub()
            Dim flow = NewFlow(SixLockers())
            flow.Retrieve() : flow.Submit()
            flow.Reply(Taken())
            Check(flow.State.Screen = ScreenName.Fault, "error, not choose")
        End Sub)

        Test("help overlay opens, closes, and closes itself after 60 s", Sub()
            Dim flow = NewFlow(SixLockers())
            flow.OpenHelp()
            Check(flow.State.HelpOpen, "open")
            flow.CloseHelp()
            Check(Not flow.State.HelpOpen, "closed")
            flow.OpenHelp()
            _now += 59999 : flow.Tick()
            Check(flow.State.HelpOpen, "still open at 59.999 s")
            _now += 1 : flow.Tick()
            Check(Not flow.State.HelpOpen, "closed at 60 s")
        End Sub)

        Test("fault from anywhere goes to the error screen and home after 8 s", Sub()
            Dim flow = NewFlow(SixLockers())
            flow.Store()
            flow.Fault("Terjadi gangguan", Nothing)
            Check(flow.State.Screen = ScreenName.Fault, "fault screen")
            _now += 8000 : flow.Tick()
            Check(flow.State.Screen = ScreenName.Home, "home")
        End Sub)

        Test("states are not changed in place", Sub()
            Dim flow = NewFlow(SixLockers())
            Dim before = flow.State
            flow.Store()
            Check(before.Screen = ScreenName.Home, "old snapshot still Home")
            Check(flow.State IsNot before, "new snapshot")
        End Sub)

        Test("scan buffer: fast typing + Enter gives the code, slow typing resets", Sub()
            Dim buffer As New ScanBuffer()
            For Each ch In "LKGOODTAKE01"
                buffer.Feed(ch, 100)
            Next
            Check(buffer.Submit(120) = "LKGOODTAKE01", "code")
            Check(buffer.Submit(130) Is Nothing, "empty Enter ignored")
            buffer.Feed("x"c, 1000)
            buffer.Feed("A"c, 2500)
            buffer.Feed("B"c, 2510)
            Check(buffer.Submit(2520) = "AB", "gap > 1 s resets")
            buffer.Feed("Z"c, 5000)
            Check(buffer.Submit(6500) Is Nothing, "stale buffer ignored on a late Enter")
            buffer.Feed(ChrW(9), 7000)
            Check(buffer.Submit(7001) Is Nothing, "control chars ignored")
        End Sub)

        Test("tap gesture: 5 taps within 3 s", Sub()
            Dim g As New TapGesture()
            Check(Not g.Tap(0) AndAlso Not g.Tap(500) AndAlso Not g.Tap(1000) AndAlso Not g.Tap(1500), "four taps not enough")
            Check(g.Tap(2000), "fifth tap within 3 s exits")
            Dim slow As New TapGesture()
            Dim fired = False
            For i = 0 To 9
                fired = fired OrElse slow.Tap(i * 800L)
            Next
            Check(Not fired, "taps 0.8 s apart never reach 5 within 3 s")
        End Sub)

        Test("config: args, ini, default", Sub()
            Dim c = AppConfig.Parse({"--server", "http://10.0.0.5:3000/", "--windowed", "1024x600", "--hide-cursor"}, Nothing)
            Check(c.Server = "http://10.0.0.5:3000", "server from args, trailing slash dropped: " & c.Server)
            Check(c.Windowed.HasValue AndAlso c.Windowed.Value.Width = 1024 AndAlso c.Windowed.Value.Height = 600, "windowed")
            Check(c.HideCursor, "hide cursor")
            Dim ini = AppConfig.Parse(New String() {}, "# comment" & vbCrLf & "server = http://192.168.1.10:3000" & vbCrLf)
            Check(ini.Server = "http://192.168.1.10:3000", "server from ini: " & ini.Server)
            Check(Not ini.Windowed.HasValue, "fullscreen by default")
            Dim def = AppConfig.Parse(New String() {}, Nothing)
            Check(def.Server = AppConfig.DefaultServer, "default server")
            Dim bad = AppConfig.Parse({"--server", "ftp://x"}, Nothing)
            Check(bad.Server = AppConfig.DefaultServer AndAlso bad.Warning IsNot Nothing, "bad url falls back with warning")
            Dim bare = AppConfig.Parse({"--windowed"}, Nothing)
            Check(bare.Windowed.Value.Width = 800, "bare --windowed is 800x480")
        End Sub)

        Test("parsers: lockers (with and without help), help, scan replies", Sub()
            Dim r = ApiClient.ParseLockers("{""lockers"":[{""id"":""a1"",""label"":""Loker A01"",""state"":""available""},{""id"":""a2"",""label"":""Loker A02"",""state"":""used""},{""id"":""a3"",""label"":""Loker A03"",""state"":""disabled""},{""id"":""a4"",""label"":""x"",""state"":""weird""},{""id"":""a5"",""label"":""x"",""state"":""used""},{""id"":""a6"",""label"":""x"",""state"":""used""},{""id"":""a7"",""label"":""x"",""state"":""used""}]}")
            Check(r IsNot Nothing AndAlso r.Lockers.Count = 6, "at most 6 lockers")
            Check(r.Lockers(0).State = LockerState.Available AndAlso r.Lockers(1).State = LockerState.Used AndAlso r.Lockers(3).State = LockerState.Disabled, "states")
            Check(r.Help Is Nothing, "no help block")
            Dim withHelp = ApiClient.ParseLockers("{""lockers"":[],""help"":{""title"":""Butuh bantuan?"",""lines"":[{""label"":""Telepon"",""value"":""0812"",""large"":true}]}}")
            Check(withHelp.Help IsNot Nothing AndAlso withHelp.Help.Lines(0).Large, "help inside lockers")
            Check(ApiClient.ParseLockers("<html>") Is Nothing, "garbage is Nothing")
            Dim emptyHelp = ApiClient.ParseHelp(ApiClient.Deserialize("{""title"":""Bantuan"",""lines"":[]}"))
            Check(emptyHelp Is Nothing, "help without lines is rejected, the old texts stay")
            Check(HelpInfo.Fallback().Lines(0).Value = "Hubungi petugas di lokasi.", "fallback text")
            Check(ScanReply.NoAnswer().Message <> ScanReply.Offline().Message, "timeout is not reported as offline")
            Dim ok = ApiClient.ParseScan(200, "{""ok"":true,""action"":""assign"",""lockerId"":""a3"",""lockerLabel"":""Loker A03"",""firstName"":""Budi"",""instruction"":""Taruh barangmu, lalu tutup pintu.""}")
            Check(ok.Ok AndAlso ok.Outcome.LockerLabel = "Loker A03" AndAlso ok.Outcome.FirstName = "Budi", "success")
            Dim bad = ApiClient.ParseScan(404, "{""ok"":false,""code"":""not_found"",""message"":""Barcode tidak dikenal"",""hint"":null,""chooseAgain"":false}")
            Check(Not bad.Ok AndAlso bad.Message = "Barcode tidak dikenal" AndAlso bad.Hint Is Nothing, "failure as-is")
            Dim taken = ApiClient.ParseScan(409, "{""ok"":false,""code"":""conflict"",""message"":""Loker itu baru saja dipakai orang lain. Pilih loker lain.""}")
            Check(taken.ChooseAgain, "conflict + taken message implies chooseAgain")
            Dim junk = ApiClient.ParseScan(502, "Bad Gateway")
            Check(Not junk.Ok AndAlso junk.Message.Length > 0, "non-JSON error gets a generic message")
            Check(LockerCell.ShortLabel("Loker A03") = "A03" AndAlso LockerCell.ShortLabel("B1") = "B1", "short label")
        End Sub)

        Console.WriteLine()
        Console.WriteLine(String.Format("{0} checks, {1} failed", _count, _failures))
        Return If(_failures = 0, 0, 1)
    End Function
End Module
