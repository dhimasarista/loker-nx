' Console tests of the UI-free parts: HmiFlow, ScanBuffer, TapGesture,
' AppConfig and the JSON parsers. Run with tests\run-tests.cmd.

Imports System.Collections.Generic
Imports System.Linq

Public Module FlowTests
    Private _now As Long
    Private _failures As Integer
    Private _count As Integer

    Private Function Clock() As Long
        Return _now
    End Function

    Private Function NewFlow(ParamArray cells As LockerCell()) As HmiFlow
        _now = 1000
        Dim flow As New HmiFlow(AddressOf Clock)
        flow.Lockers(cells)
        Return flow
    End Function

    Private Function Cell(id As String, state As LockerState) As LockerCell
        Return New LockerCell(id, "LOKER-" & id.Substring(1), state)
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
        Return ScanReply.Failure("conflict", "Loker itu baru saja dipakai orang lain. Pilih loker lain.", Nothing)
    End Function

    Private Function AllUsedLockers() As LockerCell()
        Return {Cell("A01", LockerState.Used), Cell("A02", LockerState.Disabled), Cell("A03", LockerState.Used)}
    End Function

    Private Function Assigned() As ScanReply
        Return ScanReply.Success(New ScanOutcome("assign", "A03", "LOKER-03", "Budi", "Taruh barangmu, lalu tutup pintu."))
    End Function

    Public Function Main() As Integer
        Test("simpan goes straight to the store scan prompt", Sub()
            Dim flow = NewFlow(SixLockers())
            flow.Store()
            Check(flow.State.Screen = ScreenName.Scan, "screen is Scan")
            Check(flow.State.Intent = ScanIntent.Store, "intent store")
            Check(flow.State.CanSubmit(), "a scan is accepted")
        End Sub)

        Test("simpan with a single free locker still goes to the scan prompt", Sub()
            Dim flow = NewFlow(Cell("A01", LockerState.Used), Cell("A02", LockerState.Available))
            flow.Store()
            Check(flow.State.Screen = ScreenName.Scan AndAlso flow.State.Intent = ScanIntent.Store, "scan store")
        End Sub)

        Test("simpan with no free locker shows all-used, Kembali goes home", Sub()
            Dim flow = NewFlow(AllUsedLockers())
            flow.Store()
            Check(flow.State.Screen = ScreenName.AllUsed, "all-used screen")
            Check(Not flow.State.CanSubmit(), "no scan accepted on all-used")
            flow.Cancel()
            Check(flow.State.Screen = ScreenName.Home, "Kembali goes home")
        End Sub)

        Test("simpan before any poll (no lockers known) shows all-used", Sub()
            _now = 1000
            Dim flow As New HmiFlow(AddressOf Clock)
            flow.Store()
            Check(flow.State.Screen = ScreenName.AllUsed, "all-used without locker data")
        End Sub)

        Test("all-used follows the latest poll", Sub()
            Dim flow = NewFlow(SixLockers())
            flow.Lockers(AllUsedLockers())
            flow.Store()
            Check(flow.State.Screen = ScreenName.AllUsed, "all used after the poll")
            flow.Cancel()
            flow.Lockers(SixLockers())
            flow.Store()
            Check(flow.State.Screen = ScreenName.Scan, "scan once a locker is free again")
        End Sub)

        Test("a poll on the all-used screen does not change the screen", Sub()
            Dim flow = NewFlow(AllUsedLockers())
            flow.Store()
            flow.Lockers(SixLockers())
            Check(flow.State.Screen = ScreenName.AllUsed, "still all-used until Kembali")
        End Sub)

        Test("all-used returns home by itself after 8 s", Sub()
            Dim flow = NewFlow(AllUsedLockers())
            flow.Store()
            _now += 7999 : flow.Tick()
            Check(flow.State.Screen = ScreenName.AllUsed, "still all-used at 7.999 s")
            _now += 1 : flow.Tick()
            Check(flow.State.Screen = ScreenName.Home, "home at 8 s")
        End Sub)

        Test("simpan and ambil only act on Home", Sub()
            Dim flow = NewFlow(SixLockers())
            flow.Retrieve()
            flow.Store()
            Check(flow.State.Screen = ScreenName.Scan AndAlso flow.State.Intent = ScanIntent.Retrieve, "store ignored on scan")
            flow.Cancel()
            flow.Store()
            flow.Retrieve()
            Check(flow.State.Intent = ScanIntent.Store, "retrieve ignored on scan")
        End Sub)

        Test("cancel on the scan prompt goes home, cancel on Home does nothing", Sub()
            Dim flow = NewFlow(SixLockers())
            Dim home = flow.State
            flow.Cancel()
            Check(flow.State Is home, "no change on Home")
            flow.Store()
            flow.Cancel()
            Check(flow.State.Screen = ScreenName.Home, "Batal goes home")
        End Sub)

        Test("retrieve goes straight to scan", Sub()
            Dim flow = NewFlow(SixLockers())
            flow.Retrieve()
            Check(flow.State.Screen = ScreenName.Scan AndAlso flow.State.Intent = ScanIntent.Retrieve, "scan retrieve")
        End Sub)

        Test("idle timers: store scan 15 s, retrieve scan 15 s, result 8 s, home never", Sub()
            Dim flow = NewFlow(SixLockers())
            flow.Store()
            _now += 14999 : flow.Tick()
            Check(flow.State.Screen = ScreenName.Scan, "store scan still at 14.999 s")
            _now += 1 : flow.Tick()
            Check(flow.State.Screen = ScreenName.Home, "home at 15 s")
            flow.Retrieve()
            _now += 14999 : flow.Tick()
            Check(flow.State.Screen = ScreenName.Scan, "retrieve scan still at 14.999 s")
            _now += 1 : flow.Tick()
            Check(flow.State.Screen = ScreenName.Home, "home at 15 s")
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
            flow.Store()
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

        Test("store success shows the locker the server assigned", Sub()
            Dim flow = NewFlow(SixLockers())
            flow.Store()
            flow.Submit()
            flow.Reply(Assigned())
            Check(flow.State.Screen = ScreenName.Result, "result")
            Check(flow.State.Outcome.LockerLabel = "LOKER-03", "server's locker label")
            Check(flow.State.Outcome.FirstName = "Budi", "first name")
            Check(flow.State.Outcome.Instruction = "Taruh barangmu, lalu tutup pintu.", "server's instruction")
            flow.Cancel()
            Check(flow.State.Screen = ScreenName.Home, "Selesai goes home")
        End Sub)

        Test("taken conflict on store is a plain error, then home", Sub()
            Dim flow = NewFlow(SixLockers())
            flow.Store()
            flow.Submit()
            flow.Reply(Taken())
            Check(flow.State.Screen = ScreenName.Fault, "error screen")
            Check(flow.State.Message.StartsWith("Loker itu baru saja dipakai"), "server message as-is")
            _now += 8000 : flow.Tick()
            Check(flow.State.Screen = ScreenName.Home, "home after 8 s")
        End Sub)

        Test("no-answer timeout on store shows its own error", Sub()
            Dim flow = NewFlow(SixLockers())
            flow.Store()
            flow.Submit()
            flow.Reply(ScanReply.NoAnswer())
            Check(flow.State.Screen = ScreenName.Fault AndAlso flow.State.Message = "Belum ada jawaban dari sistem", "timeout error")
        End Sub)

        Test("other failures show the error screen with message and hint", Sub()
            Dim flow = NewFlow(SixLockers())
            flow.Retrieve()
            flow.Submit()
            flow.Reply(ScanReply.Failure("not_found", "Barcode tidak dikenal", "Pakai barcode dari akun kamu."))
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
            Check(flow.State.Message = "Koneksi ke sistem terputus, mencoba lagi", "offline message")
            flow.Lockers(SixLockers())
            Check(flow.State.Online, "recovered")
        End Sub)

        Test("taken message on retrieve is a plain error", Sub()
            Dim flow = NewFlow(SixLockers())
            flow.Retrieve() : flow.Submit()
            flow.Reply(Taken())
            Check(flow.State.Screen = ScreenName.Fault, "error screen")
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
            Check(flow.State.Screen = ScreenName.Scan, "new snapshot is Scan")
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
            Check(Not ini.Kiosk, "not locked down by default")
            Check(AppConfig.Parse({"--kiosk"}, Nothing).Kiosk, "--kiosk locks down")
            Check(AppConfig.Parse({}, "kiosk=true").Kiosk, "kiosk=true in hmi.ini locks down")
            Check(Not AppConfig.Parse({"--kiosk", "--windowed", "800x480"}, Nothing).Kiosk, "a window is never locked down")
            Dim def = AppConfig.Parse(New String() {}, Nothing)
            Check(def.Server = AppConfig.DefaultServer, "default server")
            Dim bad = AppConfig.Parse({"--server", "ftp://x"}, Nothing)
            Check(bad.Server = AppConfig.DefaultServer AndAlso bad.Warning IsNot Nothing, "bad url falls back with warning")
            Dim bare = AppConfig.Parse({"--windowed"}, Nothing)
            Check(bare.Windowed.Value.Width = 800, "bare --windowed is 800x480")
        End Sub)

        Test("parsers: lockers (with and without help), help, scan replies", Sub()
            Dim r = ApiClient.ParseLockers("{""lockers"":[{""id"":""a1"",""label"":""LOKER-01"",""state"":""available""},{""id"":""a2"",""label"":""LOKER-02"",""state"":""used""},{""id"":""a3"",""label"":""LOKER-03"",""state"":""disabled""},{""id"":""a4"",""label"":""x"",""state"":""weird""},{""id"":""a5"",""label"":""x"",""state"":""used""},{""id"":""a6"",""label"":""x"",""state"":""used""},{""id"":""a7"",""label"":""x"",""state"":""used""}]}")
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
            Dim ok = ApiClient.ParseScan(200, "{""ok"":true,""action"":""assign"",""lockerId"":""a3"",""lockerLabel"":""LOKER-03"",""firstName"":""Budi"",""instruction"":""Taruh barangmu, lalu tutup pintu.""}")
            Check(ok.Ok AndAlso ok.Outcome.LockerLabel = "LOKER-03" AndAlso ok.Outcome.FirstName = "Budi", "success")
            Dim bad = ApiClient.ParseScan(404, "{""ok"":false,""code"":""not_found"",""message"":""Barcode tidak dikenal"",""hint"":null}")
            Check(Not bad.Ok AndAlso bad.Message = "Barcode tidak dikenal" AndAlso bad.Hint Is Nothing, "failure as-is")
            Dim taken = ApiClient.ParseScan(409, "{""ok"":false,""code"":""conflict"",""message"":""Semua loker sedang dipakai"",""chooseAgain"":true}")
            Check(Not taken.Ok AndAlso taken.Code = "conflict" AndAlso taken.Message = "Semua loker sedang dipakai", "conflict is a plain failure, extra fields ignored")
            Dim junk = ApiClient.ParseScan(502, "Bad Gateway")
            Check(Not junk.Ok AndAlso junk.Message.Length > 0, "non-JSON error gets a generic message")
            Check(LockerCell.ShortLabel("LOKER-03") = "03" AndAlso LockerCell.ShortLabel("B1") = "B1", "short label")
        End Sub)

        Test("door warning: locks the HMI, drops the screen, clears to Home", Sub()
            Dim flow = NewFlow(SixLockers())
            flow.Store()
            flow.Submit()
            _now += 100
            flow.Lockers(SixLockers(), {"LOKER-03"})
            Check(flow.State.Screen = ScreenName.DoorOpen, "warning screen")
            Check(flow.State.DoorWarning.Count = 1 AndAlso flow.State.DoorWarning(0) = "LOKER-03", "label kept")
            Check(Not flow.State.CanSubmit(), "no scan while the warning lasts")
            Check(Not flow.State.TimeoutMs().HasValue, "the warning has no timeout")
            flow.Reply(Assigned())
            Check(flow.State.Screen = ScreenName.DoorOpen, "a late scan reply is ignored")
            flow.Store()
            flow.Retrieve()
            flow.OpenHelp()
            flow.Cancel()
            Check(flow.State.Screen = ScreenName.DoorOpen AndAlso Not flow.State.HelpOpen, "taps do nothing")
            _now += 600000
            flow.Tick()
            Check(flow.State.Screen = ScreenName.DoorOpen, "no timer leaves the warning")
            flow.Lockers(SixLockers(), {"LOKER-03", "LOKER-05"})
            Check(flow.State.DoorWarning.Count = 2, "label list updates in place")
            flow.Offline()
            Check(flow.State.Screen = ScreenName.DoorOpen AndAlso Not flow.State.Online, "offline keeps the warning")
            flow.Lockers(SixLockers(), New String() {})
            Check(flow.State.Screen = ScreenName.Home AndAlso flow.State.Online, "cleared: back to Home")
            flow.Store()
            Check(flow.State.Screen = ScreenName.Scan, "usable again")
        End Sub)

        Test("door warning: closes Bantuan, wins over Fault, absent field = no warning", Sub()
            Dim flow = NewFlow(SixLockers())
            flow.OpenHelp()
            flow.Lockers(SixLockers(), {"LOKER-01"})
            Check(flow.State.Screen = ScreenName.DoorOpen AndAlso Not flow.State.HelpOpen, "Bantuan closed")
            flow.Fault("x", "y")
            Check(flow.State.Screen = ScreenName.Fault, "crash screen shows")
            flow.Lockers(SixLockers(), {"LOKER-01"})
            Check(flow.State.Screen = ScreenName.DoorOpen, "next poll puts the warning back")
            flow.Lockers(SixLockers())
            Check(flow.State.Screen = ScreenName.Home, "a poll without the field clears it")
        End Sub)

        Test("parsers: doorWarning list, absent, junk entries", Sub()
            Dim w = ApiClient.ParseLockers("{""lockers"":[],""doorWarning"":[""LOKER-03"","" "",5,""LOKER-04""]}")
            Check(w.DoorWarning.Count = 2 AndAlso w.DoorWarning(0) = "LOKER-03" AndAlso w.DoorWarning(1) = "LOKER-04", "labels only")
            Check(ApiClient.ParseLockers("{""lockers"":[]}").DoorWarning.Count = 0, "absent field is empty")
            Check(ApiClient.ParseLockers("{""lockers"":[],""doorWarning"":""x""}").DoorWarning.Count = 0, "wrong type is empty")
            Dim refused = ApiClient.ParseScan(423, "{""ok"":false,""code"":""door_open"",""message"":""Ada pintu yang belum tertutup, mohon tutup dulu"",""hint"":null}")
            Check(Not refused.Ok AndAlso refused.Code = "door_open", "423 is a plain failure")
        End Sub)

        Console.WriteLine()
        Console.WriteLine(String.Format("{0} checks, {1} failed", _count, _failures))
        Return If(_failures = 0, 0, 1)
    End Function
End Module
