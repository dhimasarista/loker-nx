' Plain data shapes of the public HMI API. Instances are never changed after
' construction: every field is set in the constructor and exposed read-only.

Imports System.Collections.Generic
Imports System.Collections.ObjectModel

Public Enum LockerState
    Available
    Used
    Disabled
End Enum

Public NotInheritable Class LockerCell
    Private ReadOnly _id As String
    Private ReadOnly _label As String
    Private ReadOnly _state As LockerState

    Public Sub New(id As String, label As String, state As LockerState)
        _id = id
        _label = label
        _state = state
    End Sub

    Public ReadOnly Property Id As String
        Get
            Return _id
        End Get
    End Property

    Public ReadOnly Property Label As String
        Get
            Return _label
        End Get
    End Property

    Public ReadOnly Property State As LockerState
        Get
            Return _state
        End Get
    End Property

    Public Function WithState(newState As LockerState) As LockerCell
        Return New LockerCell(_id, _label, newState)
    End Function

    ''' <summary>"Loker A03" reads as "A03": the cell already says it is a locker.</summary>
    Public Shared Function ShortLabel(text As String) As String
        If text Is Nothing Then Return ""
        Dim trimmed = text.Trim()
        If trimmed.StartsWith("loker", StringComparison.OrdinalIgnoreCase) AndAlso
           trimmed.Length > 5 AndAlso Char.IsWhiteSpace(trimmed(5)) Then
            Dim rest = trimmed.Substring(6).Trim()
            If rest.Length > 0 Then Return rest
        End If
        Return trimmed
    End Function
End Class

Public NotInheritable Class HelpLine
    Public ReadOnly Label As String
    Public ReadOnly Value As String
    ''' <summary>Phone numbers, shown large.</summary>
    Public ReadOnly Large As Boolean

    Public Sub New(label As String, value As String, large As Boolean)
        Me.Label = If(label, "")
        Me.Value = If(value, "")
        Me.Large = large
    End Sub
End Class

Public NotInheritable Class HelpInfo
    Public ReadOnly Title As String
    Public ReadOnly Lines As ReadOnlyCollection(Of HelpLine)

    Public Sub New(title As String, lines As IList(Of HelpLine))
        Me.Title = If(String.IsNullOrWhiteSpace(title), "Bantuan", title)
        Me.Lines = New ReadOnlyCollection(Of HelpLine)(New List(Of HelpLine)(lines))
    End Sub

    ''' <summary>Shown until the server sends the admin's texts.</summary>
    Public Shared Function Fallback() As HelpInfo
        Return New HelpInfo("Bantuan", {New HelpLine("", "Hubungi petugas di lokasi.", False)})
    End Function
End Class

Public NotInheritable Class ScanOutcome
    Public ReadOnly Action As String
    Public ReadOnly LockerId As String
    Public ReadOnly LockerLabel As String
    Public ReadOnly FirstName As String
    Public ReadOnly Instruction As String

    Public Sub New(action As String, lockerId As String, lockerLabel As String,
                   firstName As String, instruction As String)
        Me.Action = If(action, "")
        Me.LockerId = If(lockerId, "")
        Me.LockerLabel = If(lockerLabel, "")
        Me.FirstName = If(firstName, "")
        Me.Instruction = If(instruction, "")
    End Sub
End Class

''' <summary>The answer to one scan: either an outcome or a failure message.</summary>
Public NotInheritable Class ScanReply
    Public Const TakenPrefix As String = "Loker itu baru saja dipakai"

    Public ReadOnly Ok As Boolean
    Public ReadOnly Outcome As ScanOutcome
    Public ReadOnly Code As String
    Public ReadOnly Message As String
    Public ReadOnly Hint As String
    ''' <summary>The chosen locker went to someone else: show the choice again.</summary>
    Public ReadOnly ChooseAgain As Boolean

    Private Sub New(ok As Boolean, outcome As ScanOutcome, code As String,
                    message As String, hint As String, chooseAgain As Boolean)
        Me.Ok = ok
        Me.Outcome = outcome
        Me.Code = If(code, "")
        Me.Message = If(message, "")
        Me.Hint = hint
        Me.ChooseAgain = chooseAgain
    End Sub

    Public Shared Function Success(outcome As ScanOutcome) As ScanReply
        Return New ScanReply(True, outcome, "", "", Nothing, False)
    End Function

    ''' <summary>
    ''' A refused scan. chooseAgain is also inferred from a conflict whose
    ''' message says the locker was just taken, for servers without the flag.
    ''' </summary>
    Public Shared Function Failure(code As String, message As String, hint As String,
                                   chooseAgain As Boolean) As ScanReply
        Dim taken = chooseAgain OrElse
            (code = "conflict" AndAlso message IsNot Nothing AndAlso
             message.StartsWith(TakenPrefix, StringComparison.Ordinal))
        Dim cleanHint = If(String.IsNullOrWhiteSpace(hint), Nothing, hint)
        Return New ScanReply(False, Nothing, code, message, cleanHint, taken)
    End Function

    ''' <summary>
    ''' The request may have reached the server but no answer came back in
    ''' time, so the locker may already be open: say so instead of "offline".
    ''' </summary>
    Public Shared Function NoAnswer() As ScanReply
        Return Failure("timeout", "Belum ada jawaban dari server",
                       "Cek loker dulu sebelum scan lagi. Kalau masih gagal, tekan Bantuan.", False)
    End Function

    ''' <summary>The server could not be reached at all.</summary>
    Public Shared Function Offline() As ScanReply
        Return Failure("offline", "Perangkat loker sedang offline, coba lagi sebentar lagi",
                       "Kalau masih gagal, tekan Bantuan.", False)
    End Function
End Class
