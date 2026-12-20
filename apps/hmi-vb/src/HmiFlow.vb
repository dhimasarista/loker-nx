' Screen flow of the HMI, free of any UI. It mirrors apps/web/app/hmi/
' _components/hmi-flow.ts: every input (button, scan, poll result, clock tick)
' is an event, and each event turns the current HmiState into a new one.
' Time and randomness are injected so the tests can drive both.

Imports System.Collections.Generic
Imports System.Collections.ObjectModel
Imports System.Linq

Public Enum ScreenName
    Home
    Choose
    Scan
    Result
    Fault
End Enum

Public Enum ScanIntent
    Store
    Retrieve
End Enum

Public Module FlowTimings
    Public Const PollMs As Integer = 3000
    Public Const HelpPollMs As Integer = 30000
    Public Const ScanIdleMs As Integer = 15000
    Public Const ChooseIdleMs As Integer = 30000
    Public Const ResultMs As Integer = 8000
    Public Const HelpMs As Integer = 60000
End Module

''' <summary>One snapshot of the HMI. Never changed: transitions return a copy.</summary>
Public NotInheritable Class HmiState
    Private _screen As ScreenName = ScreenName.Home
    Private _since As Long
    Private _selectedId As String
    Private _notice As String
    Private _intent As ScanIntent
    Private _lockerId As String
    Private _lockerLabel As String
    Private _pending As Boolean
    Private _outcome As ScanOutcome
    Private _message As String
    Private _hint As String
    Private _help As Boolean
    Private _helpSince As Long
    Private _lockers As ReadOnlyCollection(Of LockerCell)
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
    ''' <summary>Choose screen: the highlighted locker; Nothing means none is free.</summary>
    Public ReadOnly Property SelectedId As String
        Get
            Return _selectedId
        End Get
    End Property
    Public ReadOnly Property Notice As String
        Get
            Return _notice
        End Get
    End Property
    Public ReadOnly Property Intent As ScanIntent
        Get
            Return _intent
        End Get
    End Property
    Public ReadOnly Property LockerId As String
        Get
            Return _lockerId
        End Get
    End Property
    Public ReadOnly Property LockerLabel As String
        Get
            Return _lockerLabel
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
            Case ScreenName.Choose
                Return ChooseIdleMs
            Case ScreenName.Scan
                If _pending Then Return Nothing
                Return ScanIdleMs
            Case ScreenName.Result, ScreenName.Fault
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
        s._selectedId = Nothing
        s._notice = Nothing
        s._lockerId = Nothing
        s._lockerLabel = Nothing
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

    ''' <summary>Keeps a still-available choice, otherwise picks a new one at random.</summary>
    Public Shared Function Preselect(lockers As IEnumerable(Of LockerCell), current As String,
                                     random As Func(Of Integer, Integer)) As String
        Dim free = lockers.Where(Function(l) l.State = LockerState.Available).ToList()
        If current IsNot Nothing AndAlso free.Any(Function(l) l.Id = current) Then Return current
        If free.Count = 0 Then Return Nothing
        Dim index = Math.Min(free.Count - 1, Math.Max(0, random(free.Count)))
        Return free(index).Id
    End Function

    ' ---- transitions ----------------------------------------------------------

    Friend Function OnLockers(lockers As IEnumerable(Of LockerCell), random As Func(Of Integer, Integer)) As HmiState
        Dim s = Copy()
        s._lockers = Freeze(lockers)
        s._online = True
        If s._screen = ScreenName.Choose Then
            s._selectedId = Preselect(s._lockers, _selectedId, random)
        End If
        Return s
    End Function

    Friend Function OnOffline() As HmiState
        If Not _online Then Return Me
        Dim s = Copy()
        s._online = False
        Return s
    End Function

    Friend Function OnStore(random As Func(Of Integer, Integer), now As Long) As HmiState
        If _screen <> ScreenName.Home Then Return Me
        Dim s = Go(ScreenName.Choose, now)
        s._selectedId = Preselect(_lockers, Nothing, random)
        Return s
    End Function

    Friend Function OnRetrieve(now As Long) As HmiState
        If _screen <> ScreenName.Home Then Return Me
        Dim s = Go(ScreenName.Scan, now)
        s._intent = ScanIntent.Retrieve
        Return s
    End Function

    Friend Function OnSelect(id As String) As HmiState
        If _screen <> ScreenName.Choose Then Return Me
        Dim locker = FindLocker(id)
        If locker Is Nothing OrElse locker.State <> LockerState.Available Then Return Me
        Dim s = Copy()
        s._selectedId = id
        Return s
    End Function

    Friend Function OnConfirm(now As Long) As HmiState
        If _screen <> ScreenName.Choose Then Return Me
        Dim locker = FindLocker(_selectedId)
        If locker Is Nothing OrElse locker.State <> LockerState.Available Then Return Me
        Dim s = Go(ScreenName.Scan, now)
        s._intent = ScanIntent.Store
        s._lockerId = locker.Id
        s._lockerLabel = locker.Label
        Return s
    End Function

    Friend Function OnCancel(now As Long) As HmiState
        If _screen = ScreenName.Home Then Return Me
        If _screen = ScreenName.Scan AndAlso _pending Then Return Me
        Return Go(ScreenName.Home, now)
    End Function

    Friend Function OnSubmit() As HmiState
        If Not CanSubmit() Then Return Me
        Dim s = Copy()
        s._pending = True
        Return s
    End Function

    Friend Function OnReply(reply As ScanReply, random As Func(Of Integer, Integer), now As Long) As HmiState
        If _screen <> ScreenName.Scan OrElse Not _pending Then Return Me
        If reply.Ok Then
            Dim done = Go(ScreenName.Result, now)
            done._outcome = reply.Outcome
            Return done
        End If
        If reply.ChooseAgain AndAlso _intent = ScanIntent.Store Then
            ' The locker just refused as taken stays grey until a poll says otherwise.
            Dim taken = _lockerId
            Dim marked = _lockers.Select(Function(l) If(l.Id = taken AndAlso l.State = LockerState.Available,
                                                        l.WithState(LockerState.Used), l)).ToList()
            Dim again = Go(ScreenName.Choose, now)
            again._lockers = Freeze(marked)
            again._selectedId = Preselect(marked, Nothing, random)
            again._notice = reply.Message
            Return again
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
        Dim s = Copy()
        s._help = open
        If open Then s._helpSince = now
        Return s
    End Function
End Class

''' <summary>Holds the current state and raises StateChanged when it changes.</summary>
Public NotInheritable Class HmiFlow
    Private ReadOnly _clock As Func(Of Long)
    Private ReadOnly _random As Func(Of Integer, Integer)
    Private _state As HmiState

    Public Event StateChanged As EventHandler

    Public Sub New(clock As Func(Of Long), random As Func(Of Integer, Integer))
        _clock = clock
        _random = random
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

    Public Sub Lockers(list As IEnumerable(Of LockerCell))
        Apply(_state.OnLockers(list, _random))
    End Sub

    Public Sub Offline()
        Apply(_state.OnOffline())
    End Sub

    Public Sub Store()
        Apply(_state.OnStore(_random, _clock()))
    End Sub

    Public Sub Retrieve()
        Apply(_state.OnRetrieve(_clock()))
    End Sub

    Public Sub SelectLocker(id As String)
        Apply(_state.OnSelect(id))
    End Sub

    Public Sub Confirm()
        Apply(_state.OnConfirm(_clock()))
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
        Apply(_state.OnReply(answer, _random, _clock()))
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
