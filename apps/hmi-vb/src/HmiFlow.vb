' Screen flow of the HMI, free of any UI. It mirrors apps/web/app/hmi/
' _components/hmi-flow.ts: every input (button, scan, poll result, clock tick)
' is an event, and each event turns the current HmiState into a new one.
' Time is injected so the tests can drive it. Simpan never picks a locker:
' the server assigns a random available one and the result shows its label.

Imports System.Collections.Generic
Imports System.Collections.ObjectModel
Imports System.Linq

Public Enum ScreenName
    Home
    ''' <summary>Simpan tapped while no locker is available.</summary>
    AllUsed
    Scan
    Result
    Fault
    ''' <summary>A door stayed open: nothing else works until every door is shut.</summary>
    DoorOpen
End Enum

Public Enum ScanIntent
    Store
    Retrieve
End Enum

Public Module FlowTimings
    Public Const PollMs As Integer = 1000
    Public Const HelpPollMs As Integer = 30000
    Public Const ScanIdleMs As Integer = 15000
    Public Const ResultMs As Integer = 8000
    Public Const HelpMs As Integer = 60000
End Module

''' <summary>One snapshot of the HMI. Never changed: transitions return a copy.</summary>
Public NotInheritable Class HmiState
    Private _screen As ScreenName = ScreenName.Home
    Private _since As Long
    Private _intent As ScanIntent
    Private _pending As Boolean
    Private _outcome As ScanOutcome
    Private _message As String
    Private _hint As String
    Private _help As Boolean
    Private _helpSince As Long
    Private _lockers As ReadOnlyCollection(Of LockerCell)
    Private _doorWarning As ReadOnlyCollection(Of String) = New ReadOnlyCollection(Of String)(New List(Of String)())
    Private _online As Boolean = True

    Public Sub New(lockers As IEnumerable(Of LockerCell), now As Long)
        _lockers = Freeze(lockers)
        _since = now
    End Sub

    Public ReadOnly Property Screen As ScreenName
        Get
            Return _screen
        End Get
    End Property
    ''' <summary>Clock time the current screen appeared; its idle timer counts from here.</summary>
    Public ReadOnly Property ScreenSince As Long
        Get
            Return _since
        End Get
    End Property
    Public ReadOnly Property Intent As ScanIntent
        Get
            Return _intent
        End Get
    End Property
    ''' <summary>Scan screen: a request is running, input is ignored.</summary>
    Public ReadOnly Property Pending As Boolean
        Get
            Return _pending
        End Get
    End Property
    Public ReadOnly Property Outcome As ScanOutcome
        Get
            Return _outcome
        End Get
    End Property
    Public ReadOnly Property Message As String
        Get
            Return _message
        End Get
    End Property
    Public ReadOnly Property Hint As String
        Get
            Return _hint
        End Get
    End Property
    Public ReadOnly Property HelpOpen As Boolean
        Get
            Return _help
        End Get
    End Property
    Public ReadOnly Property HelpSince As Long
        Get
            Return _helpSince
        End Get
    End Property
    Public ReadOnly Property Lockers As ReadOnlyCollection(Of LockerCell)
        Get
            Return _lockers
        End Get
    End Property
    ''' <summary>Labels of the lockers whose door stays open; empty = no warning.</summary>
    Public ReadOnly Property DoorWarning As ReadOnlyCollection(Of String)
        Get
            Return _doorWarning
        End Get
    End Property
    ''' <summary>False after a failed status poll, until the next one succeeds.</summary>
    Public ReadOnly Property Online As Boolean
        Get
            Return _online
        End Get
    End Property

    Public Function Available() As List(Of LockerCell)
        Return _lockers.Where(Function(l) l.State = LockerState.Available).ToList()
    End Function

    Public Function FindLocker(id As String) As LockerCell
        Return _lockers.FirstOrDefault(Function(l) l.Id = id)
    End Function

    ''' <summary>How long the current screen may stay; Nothing = forever.</summary>
    Public Function TimeoutMs() As Integer?
        Select Case _screen
            Case ScreenName.DoorOpen
                Return Nothing
            Case ScreenName.Scan
                If _pending Then Return Nothing
                Return ScanIdleMs
            Case ScreenName.AllUsed, ScreenName.Result, ScreenName.Fault
                Return ResultMs
            Case Else
                Return Nothing
        End Select
    End Function

    Public Function CanSubmit() As Boolean
        Return _screen = ScreenName.Scan AndAlso Not _pending
    End Function

    ' ---- copies -------------------------------------------------------------

    Private Function Copy() As HmiState
        Return DirectCast(MemberwiseClone(), HmiState)
    End Function

    ''' <summary>A new screen: clears the per-screen fields and restarts its timer.</summary>
    Private Function Go(screen As ScreenName, now As Long) As HmiState
        Dim s = Copy()
        s._screen = screen
        s._since = now
        s._pending = False
        s._outcome = Nothing
        s._message = Nothing
        s._hint = Nothing
        Return s
    End Function

    Private Shared Function Freeze(lockers As IEnumerable(Of LockerCell)) As ReadOnlyCollection(Of LockerCell)
        If lockers Is Nothing Then Return New ReadOnlyCollection(Of LockerCell)(New List(Of LockerCell)())
        Return New ReadOnlyCollection(Of LockerCell)(lockers.ToList())
    End Function

    ' ---- transitions ----------------------------------------------------------

    ''' <summary>
    ''' A poll answer. A warning that starts drops whatever was on screen (Bantuan
    ''' too) for the warning screen; when it is gone the screen is Home again.
    ''' </summary>
    Friend Function OnLockers(lockers As IEnumerable(Of LockerCell), doorWarning As IEnumerable(Of String),
                              now As Long) As HmiState
        Dim s = Copy()
        s._lockers = Freeze(lockers)
        s._doorWarning = New ReadOnlyCollection(Of String)(
            If(doorWarning, New List(Of String)()).Where(Function(l) Not String.IsNullOrWhiteSpace(l)).ToList())
        s._online = True
        If s._doorWarning.Count > 0 Then
            If _screen = ScreenName.DoorOpen Then Return s
            s._help = False
            Return s.Go(ScreenName.DoorOpen, now)
        End If
        If _screen = ScreenName.DoorOpen Then Return s.Go(ScreenName.Home, now)
        Return s
    End Function

    Friend Function OnOffline() As HmiState
        If Not _online Then Return Me
        Dim s = Copy()
        s._online = False
        Return s
    End Function

    ''' <summary>Simpan: straight to the scan prompt, unless the last poll saw no free locker.</summary>
    Friend Function OnStore(now As Long) As HmiState
        If _screen <> ScreenName.Home Then Return Me
        If Available().Count = 0 Then Return Go(ScreenName.AllUsed, now)
        Dim s = Go(ScreenName.Scan, now)
        s._intent = ScanIntent.Store
        Return s
    End Function

    Friend Function OnRetrieve(now As Long) As HmiState
        If _screen <> ScreenName.Home Then Return Me
        Dim s = Go(ScreenName.Scan, now)
        s._intent = ScanIntent.Retrieve
        Return s
    End Function

    Friend Function OnCancel(now As Long) As HmiState
        If _screen = ScreenName.Home OrElse _screen = ScreenName.DoorOpen Then Return Me
        If _screen = ScreenName.Scan AndAlso _pending Then Return Me
        Return Go(ScreenName.Home, now)
    End Function

    Friend Function OnSubmit() As HmiState
        If Not CanSubmit() Then Return Me
        Dim s = Copy()
        s._pending = True
        Return s
    End Function

    Friend Function OnReply(reply As ScanReply, now As Long) As HmiState
        If _screen <> ScreenName.Scan OrElse Not _pending Then Return Me
        If reply.Ok Then
            Dim done = Go(ScreenName.Result, now)
            done._outcome = reply.Outcome
            Return done
        End If
        Return OnFault(reply.Message, reply.Hint, now)
    End Function

    Friend Function OnFault(message As String, hint As String, now As Long) As HmiState
        Dim s = Go(ScreenName.Fault, now)
        s._message = message
        s._hint = hint
        Return s
    End Function

    Friend Function OnTick(now As Long) As HmiState
        Dim s = Me
        Dim limit = TimeoutMs()
        If limit.HasValue AndAlso now - _since >= limit.Value Then s = Go(ScreenName.Home, now)
        If s._help AndAlso now - s._helpSince >= HelpMs Then
            s = s.Copy()
            s._help = False
        End If
        Return s
    End Function

    Friend Function OnHelp(open As Boolean, now As Long) As HmiState
        If _help = open Then Return Me
        If open AndAlso _screen = ScreenName.DoorOpen Then Return Me
        Dim s = Copy()
        s._help = open
        If open Then s._helpSince = now
        Return s
    End Function
End Class

''' <summary>Holds the current state and raises StateChanged when it changes.</summary>
Public NotInheritable Class HmiFlow
    Private ReadOnly _clock As Func(Of Long)
    Private _state As HmiState

    Public Event StateChanged As EventHandler

    Public Sub New(clock As Func(Of Long))
        _clock = clock
        _state = New HmiState(Nothing, clock())
    End Sub

    Public ReadOnly Property State As HmiState
        Get
            Return _state
        End Get
    End Property

    Private Sub Apply(nextState As HmiState)
        If nextState Is _state Then Return
        _state = nextState
        RaiseEvent StateChanged(Me, EventArgs.Empty)
    End Sub

    Public Sub Lockers(list As IEnumerable(Of LockerCell), Optional doorWarning As IEnumerable(Of String) = Nothing)
        Apply(_state.OnLockers(list, doorWarning, _clock()))
    End Sub

    Public Sub Offline()
        Apply(_state.OnOffline())
    End Sub

    Public Sub Store()
        Apply(_state.OnStore(_clock()))
    End Sub

    Public Sub Retrieve()
        Apply(_state.OnRetrieve(_clock()))
    End Sub

    Public Sub Cancel()
        Apply(_state.OnCancel(_clock()))
    End Sub

    ''' <summary>Marks the scan as running; False when a scan is not allowed now.</summary>
    Public Function Submit() As Boolean
        If Not _state.CanSubmit() Then Return False
        Apply(_state.OnSubmit())
        Return True
    End Function

    Public Sub Reply(answer As ScanReply)
        Apply(_state.OnReply(answer, _clock()))
    End Sub

    ''' <summary>Shows an error screen from anywhere (used by the crash handler).</summary>
    Public Sub Fault(message As String, hint As String)
        Apply(_state.OnFault(message, hint, _clock()))
    End Sub

    Public Sub Tick()
        Apply(_state.OnTick(_clock()))
    End Sub

    Public Sub OpenHelp()
        Apply(_state.OnHelp(True, _clock()))
    End Sub

    Public Sub CloseHelp()
        Apply(_state.OnHelp(False, _clock()))
    End Sub
End Class
