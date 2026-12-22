' HTTP client of the public HMI API. Calls are blocking and meant to run on a
' background thread; the parsers are shared so the tests can feed them JSON.
'
'   GET  /api/hmi/lockers -> {lockers:[{id,label,state}], doorWarning?:[label], help?}
'   GET  /api/hmi/help    -> {title, lines:[{label,value,large}]}
'   POST /api/hmi/scan    {code, intent}  (Simpan: the server picks a random free locker)
'        200 {ok:true, action, lockerId, lockerLabel, firstName, instruction}
'        4xx/5xx {ok:false, code, message, hint?}

Imports System.Collections.Generic
Imports System.IO
Imports System.Net
Imports System.Text
Imports System.Web.Script.Serialization

Public NotInheritable Class LockersResult
    Public ReadOnly Lockers As List(Of LockerCell)
    ''' <summary>Help block sent along with the lockers, or Nothing.</summary>
    Public ReadOnly Help As HelpInfo
    ''' <summary>Labels of lockers whose door stays open; empty when the field is absent.</summary>
    Public ReadOnly DoorWarning As List(Of String)

    Public Sub New(lockers As List(Of LockerCell), help As HelpInfo, Optional doorWarning As List(Of String) = Nothing)
        Me.Lockers = lockers
        Me.Help = help
        Me.DoorWarning = If(doorWarning, New List(Of String)())
    End Sub
End Class

Public NotInheritable Class ApiClient
    Public Const MaxLockers As Integer = 6
    Public Const ReadTimeoutMs As Integer = 5000
    Public Const ScanTimeoutMs As Integer = 10000
    ''' <summary>Send's status when the request went out but the answer did not come back.</summary>
    Private Const TimedOut As Integer = -1

    Private ReadOnly _server As String

    Public Sub New(server As String)
        _server = server
    End Sub

    ''' <summary>Nothing when the server cannot be reached or answers nonsense.</summary>
    Public Function GetLockers() As LockersResult
        Dim status As Integer
        Dim body = Send("GET", "/api/hmi/lockers", Nothing, ReadTimeoutMs, status)
        If status <> 200 Then Return Nothing
        Return ParseLockers(body)
    End Function

    Public Function GetHelp() As HelpInfo
        Dim status As Integer
        Dim body = Send("GET", "/api/hmi/help", Nothing, ReadTimeoutMs, status)
        If status <> 200 Then Return Nothing
        Return ParseHelp(Deserialize(body))
    End Function

    Public Function Scan(code As String, intent As ScanIntent) As ScanReply
        Dim payload As New Dictionary(Of String, Object) From {
            {"code", code},
            {"intent", If(intent = ScanIntent.Store, "store", "retrieve")}
        }
        Dim status As Integer
        Dim body = Send("POST", "/api/hmi/scan", New JavaScriptSerializer().Serialize(payload),
                        ScanTimeoutMs, status)
        If status = 0 Then Return ScanReply.Offline()
        If status = TimedOut Then Return ScanReply.NoAnswer()
        Return ParseScan(status, body)
    End Function

    ''' <summary>
    ''' One request. status is the HTTP status, or 0 when nothing came back
    ''' (connection refused, DNS), or TimedOut when the request may have reached
    ''' the server (timeout, broken read). Error bodies are read too.
    ''' </summary>
    Private Function Send(method As String, path As String, json As String,
                          timeoutMs As Integer, ByRef status As Integer) As String
        status = 0
        Try
            Dim req = DirectCast(WebRequest.Create(_server & path), HttpWebRequest)
            req.Method = method
            req.Timeout = timeoutMs
            req.ReadWriteTimeout = timeoutMs
            req.Proxy = Nothing
            req.Accept = "application/json"
            req.Headers(HttpRequestHeader.CacheControl) = "no-store"
            If json IsNot Nothing Then
                Dim bytes = Encoding.UTF8.GetBytes(json)
                req.ContentType = "application/json"
                req.ContentLength = bytes.Length
                Using stream = req.GetRequestStream()
                    stream.Write(bytes, 0, bytes.Length)
                End Using
            End If
            Using resp = DirectCast(req.GetResponse(), HttpWebResponse)
                status = CInt(resp.StatusCode)
                Return ReadBody(resp)
            End Using
        Catch ex As WebException
            Dim resp = TryCast(ex.Response, HttpWebResponse)
            If resp Is Nothing Then
                If ex.Status = WebExceptionStatus.Timeout OrElse
                   ex.Status = WebExceptionStatus.ReceiveFailure OrElse
                   ex.Status = WebExceptionStatus.ConnectionClosed Then status = TimedOut
                Return Nothing
            End If
            Using resp
                status = CInt(resp.StatusCode)
                Return ReadBody(resp)
            End Using
        Catch ex As IOException
            ' The response broke off while reading: the server may have acted.
            If status <> 0 Then status = TimedOut
            Return Nothing
        Catch ex As UriFormatException
            Return Nothing
        End Try
    End Function

    Private Shared Function ReadBody(resp As HttpWebResponse) As String
        Using reader As New StreamReader(resp.GetResponseStream(), Encoding.UTF8)
            Return reader.ReadToEnd()
        End Using
    End Function

    ' ---- parsing (shared with the tests) --------------------------------------

    Public Shared Function Deserialize(json As String) As Object
        If String.IsNullOrWhiteSpace(json) Then Return Nothing
        Try
            Return New JavaScriptSerializer().DeserializeObject(json)
        Catch ex As ArgumentException
            Return Nothing
        Catch ex As InvalidOperationException
            Return Nothing
        End Try
    End Function

    Private Shared Function Field(obj As Object, key As String) As Object
        Dim dict = TryCast(obj, Dictionary(Of String, Object))
        If dict Is Nothing OrElse Not dict.ContainsKey(key) Then Return Nothing
        Return dict(key)
    End Function

    Private Shared Function Text(obj As Object, key As String) As String
        Dim value = Field(obj, key)
        If value Is Nothing Then Return Nothing
        Return Convert.ToString(value, System.Globalization.CultureInfo.InvariantCulture)
    End Function

    Private Shared Function Flag(obj As Object, key As String) As Boolean
        Dim value = Field(obj, key)
        Return TypeOf value Is Boolean AndAlso CBool(value)
    End Function

    Public Shared Function ParseState(text As String) As LockerState
        Select Case text
            Case "available"
                Return LockerState.Available
            Case "used"
                Return LockerState.Used
            Case Else
                Return LockerState.Disabled
        End Select
    End Function

    Public Shared Function ParseLockers(json As String) As LockersResult
        Dim root = Deserialize(json)
        Dim items = TryCast(Field(root, "lockers"), Object())
        If items Is Nothing Then Return Nothing
        Dim cells As New List(Of LockerCell)()
        For Each item In items
            Dim id = Text(item, "id")
            If String.IsNullOrEmpty(id) OrElse cells.Count >= MaxLockers Then Continue For
            Dim label = If(Text(item, "label"), id)
            cells.Add(New LockerCell(id, label, ParseState(Text(item, "state"))))
        Next
        Dim warned As New List(Of String)()
        Dim warnItems = TryCast(Field(root, "doorWarning"), Object())
        If warnItems IsNot Nothing Then
            For Each item In warnItems
                Dim label = TryCast(item, String)
                If Not String.IsNullOrWhiteSpace(label) Then warned.Add(label.Trim())
            Next
        End If
        Return New LockersResult(cells, ParseHelp(Field(root, "help")), warned)
    End Function

    Public Shared Function ParseHelp(obj As Object) As HelpInfo
        Dim title = Text(obj, "title")
        Dim items = TryCast(Field(obj, "lines"), Object())
        If title Is Nothing OrElse items Is Nothing Then Return Nothing
        Dim lines As New List(Of HelpLine)()
        For Each item In items
            Dim value = Text(item, "value")
            If String.IsNullOrWhiteSpace(value) Then Continue For
            lines.Add(New HelpLine(Text(item, "label"), value.Trim(), Flag(item, "large")))
        Next
        ' The server always sends at least one line; none means a broken reply, keep the old texts.
        If lines.Count = 0 Then Return Nothing
        Return New HelpInfo(title, lines)
    End Function

    Public Shared Function ParseScan(status As Integer, json As String) As ScanReply
        Dim root = Deserialize(json)
        If status >= 200 AndAlso status < 300 AndAlso Flag(root, "ok") Then
            Dim action = Text(root, "action")
            Dim instruction = Text(root, "instruction")
            If String.IsNullOrWhiteSpace(instruction) Then
                instruction = If(action = "retrieve", "Ambil barangmu, lalu tutup pintu.",
                                 "Taruh barangmu, lalu tutup pintu.")
            End If
            Return ScanReply.Success(New ScanOutcome(action, Text(root, "lockerId"),
                                                     Text(root, "lockerLabel"), Text(root, "firstName"),
                                                     instruction))
        End If
        Dim message = Text(root, "message")
        If String.IsNullOrWhiteSpace(message) Then
            Return ScanReply.Failure("internal", "Scan tidak bisa diproses",
                                     "Scan sekali lagi. Kalau masih gagal, tekan Bantuan.")
        End If
        Return ScanReply.Failure(Text(root, "code"), message, Text(root, "hint"))
    End Function
End Class
