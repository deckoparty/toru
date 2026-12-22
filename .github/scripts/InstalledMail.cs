using System;
using System.Diagnostics;
using System.Net;
using System.Net.Http;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web;
using System.Windows.Automation;

// Hosted Windows test only. Wait on accessibility changes, not fixed delays.
public static class InstalledMail {
    static readonly AutoResetEvent Changed = new AutoResetEvent(false);
    static AutomationElement window;
    static string stage = "window";

    static void Require(bool condition) {
        if (!condition) throw new InvalidOperationException();
    }

    static T Wait<T>(Func<T> find) where T : class {
        var elapsed = Stopwatch.StartNew();
        do {
            try {
                T value = find();
                if (value != null) return value;
            } catch (ElementNotAvailableException) { }
            var remaining = 15000 - (int)elapsed.ElapsedMilliseconds;
            if (remaining <= 0) throw new TimeoutException();
            Changed.WaitOne(remaining);
        } while (true);
    }

    static AutomationElement Find(string name) {
        return window.FindFirst(TreeScope.Descendants,
            new PropertyCondition(AutomationElement.NameProperty, name));
    }

    static void Click(string name) {
        stage = name;
        var control = Wait(() => {
            var item = Find(name);
            return item != null && item.Current.IsEnabled ? item : null;
        });
        ((InvokePattern)control.GetCurrentPattern(InvokePattern.Pattern)).Invoke();
    }

    static string Start() {
        Click("Google로 로그인");
        stage = "one-use login address";
        return Wait(() => {
            var fields = window.FindAll(TreeScope.Descendants,
                new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit));
            foreach (AutomationElement field in fields) {
                object pattern;
                if (!field.TryGetCurrentPattern(ValuePattern.Pattern, out pattern)) continue;
                string link = ((ValuePattern)pattern).Current.Value;
                if (Regex.IsMatch(link, @"^http://127\.0\.0\.1:\d+/start/[A-Za-z0-9_-]{43}$")) return link;
            }
            return null;
        });
    }

    static void Deny(string link) {
        stage = "loopback redirect and PKCE";
        using (var http = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false, UseProxy = false })) {
            http.Timeout = TimeSpan.FromSeconds(8);
            var response = http.GetAsync(link).GetAwaiter().GetResult();
            Require(response.StatusCode == HttpStatusCode.Found);
            var auth = response.Headers.Location;
            Require(auth.GetLeftPart(UriPartial.Path) == "https://accounts.google.com/o/oauth2/v2/auth");
            var args = HttpUtility.ParseQueryString(auth.Query);
            Require(args["code_challenge_method"] == "S256" && args["code_challenge"].Length == 43);
            Require(args["client_secret"] == null && args["code_verifier"] == null && args["state"].Length == 43);
            var callback = new Uri(new Uri(link), "/oauth2/callback");
            Require(callback.AbsoluteUri == args["redirect_uri"]);
            stage = "deny and retry";
            var target = callback.AbsoluteUri + "?error=access_denied&state=" + Uri.EscapeDataString(args["state"]);
            var denied = http.GetStringAsync(target).GetAwaiter().GetResult();
            Require(denied.Contains("취소"));
        }
    }

    public static void Run(string exe, bool baseline) {
        Process app = null;
        try {
            Automation.AddAutomationEventHandler(WindowPattern.WindowOpenedEvent, AutomationElement.RootElement,
                TreeScope.Children, (o, e) => Changed.Set());
            app = Process.Start(new ProcessStartInfo(exe) {
                UseShellExecute = false, WorkingDirectory = System.IO.Path.GetDirectoryName(exe)
            });
            app.WaitForInputIdle(20000);
            window = Wait(() => {
                app.Refresh();
                return app.MainWindowHandle == IntPtr.Zero ? null : AutomationElement.FromHandle(app.MainWindowHandle);
            });
            Automation.RemoveAllEventHandlers();
            Automation.AddStructureChangedEventHandler(window, TreeScope.Subtree, (o, e) => Changed.Set());
            Automation.AddAutomationPropertyChangedEventHandler(window, TreeScope.Subtree, (o, e) => Changed.Set(),
                AutomationElement.NameProperty, AutomationElement.IsEnabledProperty, ValuePattern.ValueProperty);
            Automation.AddAutomationFocusChangedEventHandler((o, e) => Changed.Set());
            try { window.SetFocus(); } catch (InvalidOperationException) { }
            Click("도구 상자");
            Click("메일");
            string link = Start();
            if (baseline) {
                Console.WriteLine("Previous release: login request ready");
                return;
            }
            stage = "address handoff button";
            Wait(() => Find("로그인 주소 복사 또는 끌기"));
            Deny(link);
            Require(Start() != link);
            Click("로그인 취소");
            Wait(() => Find("Google로 로그인"));
            Console.WriteLine("Installed Toru: clean Gmail start, PKCE, denial, retry and cancellation passed.");
        } catch (Exception error) {
            if (window != null) {
                var all = window.FindAll(TreeScope.Descendants, Condition.TrueCondition);
                var buttons = window.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button));
                var docs = window.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Document));
                Console.WriteLine("UI diagnostic: app={0}, elements={1}, buttons={2}, documents={3}, toolbox={4}",
                    window.Current.Name.Contains("또르"), all.Count, buttons.Count, docs.Count, Find("도구 상자") != null);
            }
            throw new Exception("Installed Toru check failed at: " + stage + " (" + error.GetType().Name + ")");
        } finally {
            Automation.RemoveAllEventHandlers();
            if (app != null && !app.HasExited) app.Kill();
        }
    }
}
