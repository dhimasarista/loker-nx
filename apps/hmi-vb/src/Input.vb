' Keyboard-wedge scanner capture and the hidden staff exit gesture. Both take
' the clock time as an argument so the tests can drive them.

Imports System.Collections.Generic
Imports System.Text

''' <summary>
''' Collects the characters a USB scanner types. A scanner types a whole code
''' within a few milliseconds; a gap longer than MaxGapMs means a human is
''' typing, so the buffer starts over.
''' </summary>
Public NotInheritable Class ScanBuffer
    Public Const MaxGapMs As Long = 1000
    Public Const MaxLength As Integer = 64

    Private ReadOnly _chars As New StringBuilder()
    Private _lastAt As Long

    Public Sub Feed(ch As Char, now As Long)
        If Char.IsControl(ch) Then Return
        If _chars.Length > 0 AndAlso now - _lastAt > MaxGapMs Then _chars.Clear()
        _lastAt = now
        If _chars.Length < MaxLength Then _chars.Append(ch)
    End Sub

    ''' <summary>Enter: returns the trimmed code, or Nothing when empty or stale.</summary>
    Public Function Submit(now As Long) As String
        Dim code = _chars.ToString().Trim()
        _chars.Clear()
        If code.Length = 0 OrElse now - _lastAt > MaxGapMs Then Return Nothing
        Return code
    End Function

    Public Sub Reset()
        _chars.Clear()
    End Sub
End Class

''' <summary>Five taps on the wordmark within three seconds closes the app.</summary>
Public NotInheritable Class TapGesture
    Public Const Taps As Integer = 5
    Public Const WindowMs As Long = 3000

    Private ReadOnly _times As New Queue(Of Long)()

    ''' <summary>Records a tap; True when this tap completes the gesture.</summary>
    Public Function Tap(now As Long) As Boolean
        _times.Enqueue(now)
        While _times.Count > 0 AndAlso now - _times.Peek() > WindowMs
            _times.Dequeue()
        End While
        If _times.Count < Taps Then Return False
        _times.Clear()
        Return True
    End Function
End Class
