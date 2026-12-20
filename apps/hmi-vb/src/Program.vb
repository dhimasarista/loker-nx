' Entry point: one instance only, TLS 1.2 for https servers, and a crash
' handler that shows an error screen instead of closing the kiosk.

Imports System.IO
Imports System.Net
Imports System.Threading
Imports System.Windows.Forms

Public Module Program
    Private _form As MainForm

    <STAThread>
    Public Function Main(args As String()) As Integer
        Dim createdNew As Boolean
        Using mutex As New Mutex(True, "Local\LokerHmi.SingleInstance", createdNew)
            If Not createdNew Then Return 0
            ServicePointManager.SecurityProtocol = ServicePointManager.SecurityProtocol Or SecurityProtocolType.Tls12
            Application.EnableVisualStyles()
            Application.SetCompatibleTextRenderingDefault(False)
            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException)
            AddHandler Application.ThreadException, AddressOf OnUiException
            AddHandler AppDomain.CurrentDomain.UnhandledException, AddressOf OnFatalException

            Dim config = AppConfig.Load(args, AppDomain.CurrentDomain.BaseDirectory)
            If config.Warning IsNot Nothing Then CrashLog.WriteLine(config.Warning)
            _form = New MainForm(config)
            Application.Run(_form)
            mutex.ReleaseMutex()
        End Using
        Return 0
    End Function

    Private Sub OnUiException(sender As Object, e As ThreadExceptionEventArgs)
        CrashLog.Write(e.Exception)
        If _form IsNot Nothing AndAlso Not _form.IsDisposed Then _form.ShowFault()
    End Sub

    Private Sub OnFatalException(sender As Object, e As UnhandledExceptionEventArgs)
        CrashLog.Write(TryCast(e.ExceptionObject, Exception))
    End Sub
End Module

''' <summary>Appends errors to %LOCALAPPDATA%\LokerHmi\error.log; never throws.</summary>
Public Module CrashLog
    Private Const MaxLogBytes As Long = 1024 * 1024
    Private Const RepeatWindowSeconds As Double = 60
    Private ReadOnly Gate As New Object()
    Private _lastText As String
    Private _lastAt As DateTime

    Public ReadOnly Property LogPath As String
        Get
            Return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                                "LokerHmi", "error.log")
        End Get
    End Property

    Public Sub Write(ex As Exception)
        If ex Is Nothing Then Return
        WriteLine(ex.ToString())
    End Sub

    Public Sub WriteLine(text As String)
        Try
            SyncLock Gate
                ' A fault that repeats every tick is logged once per window.
                Dim now = DateTime.UtcNow
                If text = _lastText AndAlso (now - _lastAt).TotalSeconds < RepeatWindowSeconds Then Return
                _lastText = text
                _lastAt = now
                Directory.CreateDirectory(Path.GetDirectoryName(LogPath))
                Dim info As New FileInfo(LogPath)
                If info.Exists AndAlso info.Length > MaxLogBytes Then
                    File.Copy(LogPath, LogPath & ".1", True)
                    File.Delete(LogPath)
                End If
                File.AppendAllText(LogPath, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") & " " & text & Environment.NewLine)
            End SyncLock
        Catch ex As IOException
            ' Logging must never take the kiosk down.
        Catch ex As UnauthorizedAccessException
        End Try
    End Sub
End Module
