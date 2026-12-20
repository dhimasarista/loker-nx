' Start-up options: command line first, then hmi.ini next to the exe, then
' the default server.

Imports System.Drawing
Imports System.IO

Public NotInheritable Class AppConfig
    Public Const DefaultServer As String = "http://localhost:3000"
    Public Const IniName As String = "hmi.ini"

    Public ReadOnly Server As String
    ''' <summary>Client size of a normal window; Nothing = borderless fullscreen.</summary>
    Public ReadOnly Windowed As Size?
    Public ReadOnly HideCursor As Boolean
    ''' <summary>Locked-down fullscreen: always on top, Alt+F4 blocked, focus pulled back. Off by default.</summary>
    Public ReadOnly Kiosk As Boolean
    ''' <summary>Problems found while reading the options, for the README's troubleshooting.</summary>
    Public ReadOnly Warning As String

    Private Sub New(server As String, windowed As Size?, hideCursor As Boolean, kiosk As Boolean, warning As String)
        Me.Server = server
        Me.Windowed = windowed
        Me.HideCursor = hideCursor
        Me.Kiosk = kiosk
        Me.Warning = warning
    End Sub

    Public Shared Function Load(args As String(), exeDir As String) As AppConfig
        Dim iniPath = Path.Combine(exeDir, IniName)
        Dim ini As String = Nothing
        Try
            If File.Exists(iniPath) Then ini = File.ReadAllText(iniPath)
        Catch ex As IOException
            ini = Nothing
        Catch ex As UnauthorizedAccessException
            ini = Nothing
        End Try
        Return Parse(args, ini)
    End Function

    Public Shared Function Parse(args As String(), iniText As String) As AppConfig
        Dim server As String = Nothing
        Dim windowed As Size? = Nothing
        Dim hide = False
        Dim kiosk = False
        Dim warning As String = Nothing
        Dim i = 0
        While i < args.Length
            Dim key = args(i).ToLowerInvariant()
            Dim value = If(i + 1 < args.Length, args(i + 1), Nothing)
            Select Case key
                Case "--server"
                    server = value
                    i += 1
                Case "--windowed"
                    windowed = ParseSize(value)
                    If windowed.HasValue Then i += 1 Else windowed = New Size(800, 480)
                Case "--hide-cursor"
                    hide = True
                Case "--kiosk"
                    kiosk = True
                Case Else
                    warning = "Opsi tidak dikenal: " & args(i)
            End Select
            i += 1
        End While
        If server Is Nothing Then server = IniValue(iniText, "server")
        Dim clean = CleanServer(server)
        If server IsNot Nothing AndAlso clean Is Nothing Then warning = "Alamat server tidak valid: " & server
        If Not kiosk Then kiosk = String.Equals(IniValue(iniText, "kiosk"), "true", StringComparison.OrdinalIgnoreCase)
        Return New AppConfig(If(clean, DefaultServer), windowed, hide, kiosk AndAlso Not windowed.HasValue, warning)
    End Function

    ''' <summary>"800x480" to a size; Nothing when it is not WxH.</summary>
    Public Shared Function ParseSize(text As String) As Size?
        If text Is Nothing Then Return Nothing
        Dim parts = text.ToLowerInvariant().Split("x"c)
        If parts.Length <> 2 Then Return Nothing
        Dim w, h As Integer
        If Not Integer.TryParse(parts(0), w) OrElse Not Integer.TryParse(parts(1), h) Then Return Nothing
        If w < 320 OrElse h < 240 OrElse w > 7680 OrElse h > 4320 Then Return Nothing
        Return New Size(w, h)
    End Function

    ''' <summary>Value of "key=value" in an ini text; '#' and ';' start comments.</summary>
    Public Shared Function IniValue(text As String, key As String) As String
        If text Is Nothing Then Return Nothing
        For Each raw In text.Split({ControlChars.Lf}, StringSplitOptions.None)
            Dim line = raw.Trim()
            If line.Length = 0 OrElse line.StartsWith("#") OrElse line.StartsWith(";") Then Continue For
            Dim eq = line.IndexOf("="c)
            If eq <= 0 Then Continue For
            If String.Equals(line.Substring(0, eq).Trim(), key, StringComparison.OrdinalIgnoreCase) Then
                Return line.Substring(eq + 1).Trim()
            End If
        Next
        Return Nothing
    End Function

    ''' <summary>An absolute http(s) URL without the trailing slash, or Nothing.</summary>
    Public Shared Function CleanServer(text As String) As String
        If String.IsNullOrWhiteSpace(text) Then Return Nothing
        Dim uri As Uri = Nothing
        If Not Uri.TryCreate(text.Trim(), UriKind.Absolute, uri) Then Return Nothing
        If uri.Scheme <> Uri.UriSchemeHttp AndAlso uri.Scheme <> Uri.UriSchemeHttps Then Return Nothing
        Return uri.GetLeftPart(UriPartial.Path).TrimEnd("/"c)
    End Function
End Class
