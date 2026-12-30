using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using System.Windows.Forms;

// This window receives only display strings. It neither captures input from
// other windows nor takes keyboard focus away from the native composer.
internal sealed class NativePill : Form
{
    [DllImport("user32.dll")]
    private static extern uint GetDpiForWindow(IntPtr window);

    private const int WM_MOUSEACTIVATE = 0x0021, MA_NOACTIVATE = 3;
    private const int WM_DPICHANGED = 0x02E0, WM_DISPLAYCHANGE = 0x007E;
    private const int LogicalWidth = 266, BarHeight = 40, AnswerHeight = 34, Gap = 4;
    private const string Notice = "本地答案无需发送。按 Enter 发给 Codex 仍可能消耗额度。";
    private const TextFormatFlags LabelFormat = TextFormatFlags.SingleLine |
        TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding |
        TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix;
    private static readonly Color Ink = Color.FromArgb(28, 50, 51);
    private static readonly Color Green = Color.FromArgb(8, 123, 102);
    private static readonly Color Border = Color.FromArgb(205, 220, 215);
    private readonly Timer repaint = new Timer { Interval = 40 };
    private readonly Timer dismissAnswer = new Timer { Interval = 7500 };
    private string lastAnswer = "";
    private readonly ToolTip hint = new ToolTip {
        ShowAlways = true, InitialDelay = 300, ReshowDelay = 150, AutoPopDelay = 15000
    };
    private readonly ContextMenuStrip menu = new ContextMenuStrip();
    private readonly ToolStripMenuItem pauseItem = new ToolStripMenuItem("暂停");
    private readonly ToolStripMenuItem autoItem = new ToolStripMenuItem("自动切档");
    private readonly ToolStripMenuItem suggestItem = new ToolStripMenuItem("只推荐");
    private volatile bool paused;
    private volatile bool automatic = true;
    private bool started, dragging, hasAnswer;
    private Point dragOffset;
    private float scale = 1;
    private string project = "识别项目中", level = "连接中", detail = "", answer = "", tone = "gray";

    internal bool Paused { get { return paused; } }
    internal bool Automatic { get { return automatic; } }

    internal NativePill()
    {
        Text = "推理刻度 · 原生助手";
        FormBorderStyle = FormBorderStyle.None;
        AutoScaleMode = AutoScaleMode.None;
        StartPosition = FormStartPosition.Manual;
        ShowInTaskbar = false;
        TopMost = true;
        BackColor = Color.White;
        DoubleBuffered = true;
        Rectangle area = Screen.FromPoint(Cursor.Position).WorkingArea;
        Bounds = new Rectangle(area.Left + area.Width / 2, area.Top + area.Height / 2, 1, 1);

        autoItem.Click += delegate { SetAutomatic(true); };
        suggestItem.Click += delegate { SetAutomatic(false); };
        pauseItem.Click += delegate {
            paused = !paused;
            pauseItem.Text = paused ? "恢复" : "暂停";
            // Never show a previous draft's answer after resuming.
            answer = "";
            level = "等待输入";
            tone = "gray";
            detail = "";
            RefreshDisplay();
        };
        autoItem.Checked = true;
        menu.Items.Add(autoItem);
        menu.Items.Add(suggestItem);
        menu.Items.Add(pauseItem);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(new ToolStripMenuItem("本地答案不会自动发送") { Enabled = false });
        menu.Items.Add(new ToolStripMenuItem("按 Enter 发送仍可能消耗额度") { Enabled = false });
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("退出", null, delegate { Close(); });
        ContextMenuStrip = menu;
        repaint.Tick += delegate { RefreshDisplay(); };
        dismissAnswer.Tick += delegate {dismissAnswer.Stop();hasAnswer=false;Fit(false);Invalidate();};
    }

    private void SetAutomatic(bool enabled)
    {
        automatic = enabled;
        autoItem.Checked = enabled;
        suggestItem.Checked = !enabled;
        RefreshDisplay();
    }

    internal void Present(string project, string level, string detail, string answer, string tone)
    {
        if (IsDisposed || Disposing || paused) return;
        project = String.IsNullOrWhiteSpace(project) ? "未识别项目" : project;
        level = String.IsNullOrWhiteSpace(level) ? "等待输入" : level;
        detail = detail ?? "";
        answer = String.IsNullOrWhiteSpace(answer) ? "" : answer;
        if (this.project == project && this.level == level && this.detail == detail &&
            this.answer == answer && this.tone == tone) return;
        this.project = project;
        this.level = level;
        this.detail = detail;
        this.answer = answer;
        this.tone = tone;
        // Coalesce updates without an idle polling loop.
        if (started && !repaint.Enabled) repaint.Start();
    }

    protected override bool ShowWithoutActivation { get { return true; } }

    protected override CreateParams CreateParams
    {
        get
        {
            CreateParams style = base.CreateParams;
            style.ExStyle |= 0x08000000 | 0x00000080; // WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW
            style.ClassStyle |= 0x00020000; // CS_DROPSHADOW
            return style;
        }
    }

    protected override void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        started = true;
        RefreshDisplay();
        Fit(true);
    }

    private void RefreshDisplay()
    {
        repaint.Stop();
        bool next = !paused && answer.Length > 0;
        if (lastAnswer!=answer)
        {
            lastAnswer=answer;
            hasAnswer = next;
            dismissAnswer.Stop();
            if(hasAnswer)dismissAnswer.Start();
            Fit(false);
        }
        string mode = paused ? "已暂停" : (automatic ? "自动切档" : "只推荐");
        string description = project + "  ·  " + mode;
        if (!paused) description += "  ·  " + level;
        if (detail.Length > 0) description += "\n" + detail;
        if (hasAnswer) description += "\n本地答案  " + answer + "\n" + Notice;
        description += "\n按住拖动，右键切换模式、暂停或退出";
        AccessibleName = description;
        hint.SetToolTip(this, description);
        Invalidate();
    }

    private int Px(int logical) { return (int)Math.Round(logical * scale); }

    private static GraphicsPath RoundBox(RectangleF b, float radius)
    {
        GraphicsPath path = new GraphicsPath();
        float d = Math.Min(radius * 2, Math.Min(b.Width, b.Height));
        path.AddArc(b.Left, b.Top, d, d, 180, 90);
        path.AddArc(b.Right - d, b.Top, d, d, 270, 90);
        path.AddArc(b.Right - d, b.Bottom - d, d, d, 0, 90);
        path.AddArc(b.Left, b.Bottom - d, d, d, 90, 90);
        path.CloseFigure();
        return path;
    }

    private void Fit(bool initial)
    {
        if (!started || IsDisposed || !IsHandleCreated) return;
        try { scale = Math.Max(1, GetDpiForWindow(Handle) / 96f); }
        catch (EntryPointNotFoundException) { scale = 1; }
        Rectangle area = Screen.FromHandle(Handle).WorkingArea;
        int w = Px(LogicalWidth), h = Px(BarHeight);
        int height = hasAnswer ? Px(BarHeight + Gap + AnswerHeight) : h;
        int x = initial ? area.Right - Px(24) - w : Left;
        int y = initial ? area.Top + Px(86) : Top;
        x = Math.Max(area.Left, Math.Min(area.Right - w, x));
        y = Math.Max(area.Top, Math.Min(area.Bottom - height, y));
        Bounds = new Rectangle(x, y, w, height);
        using (GraphicsPath outline = RoundBox(new RectangleF(0, 0, w, h), h / 2f))
        {
            Region shape = new Region(outline);
            if (hasAnswer)
            {
                int top = Px(BarHeight + Gap);
                using (GraphicsPath bubble = RoundBox(new RectangleF(0, top, w, height - top), Px(13)))
                    shape.Union(bubble);
            }
            Region = shape;
        }
        if (dragging) dragOffset = PointToClient(Cursor.Position);
        Invalidate();
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == WM_MOUSEACTIVATE) { m.Result = (IntPtr)MA_NOACTIVATE; return; }
        base.WndProc(ref m);
        if (started && IsHandleCreated && (m.Msg == WM_DPICHANGED || m.Msg == WM_DISPLAYCHANGE))
            BeginInvoke(new Action(delegate { Fit(false); }));
    }

    protected override void OnMouseDown(MouseEventArgs e)
    {
        base.OnMouseDown(e);
        if (e.Button != MouseButtons.Left) return;
        dragOffset = e.Location;
        hint.Hide(this);
        dragging = Capture = true;
    }

    protected override void OnMouseMove(MouseEventArgs e)
    {
        base.OnMouseMove(e);
        if (dragging && (e.Button & MouseButtons.Left) != 0)
            Location = Point.Subtract(Cursor.Position, new Size(dragOffset));
    }

    protected override void OnMouseCaptureChanged(EventArgs e)
    {
        base.OnMouseCaptureChanged(e);
        if (dragging && !Capture) { dragging = false; Fit(false); }
    }

    protected override void OnMouseUp(MouseEventArgs e)
    {
        base.OnMouseUp(e);
        if (e.Button == MouseButtons.Left && dragging) Capture = false;
    }

    private void Card(Graphics g, int top, int height, int radius)
    {
        using (GraphicsPath card = RoundBox(new RectangleF(.5f, top + .5f, Width - 1f, height - 1f), radius))
        using (Pen edge = new Pen(Border, Math.Max(1, scale * .85f)))
            g.DrawPath(edge, card);
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        Graphics g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        int h = Px(BarHeight);
        Card(g, 0, h, h / 2);
        bool green = !paused && tone == "green", amber = !paused && tone == "amber";
        Color accent = green ? Green : amber ? Color.FromArgb(158, 85, 10) : Color.FromArgb(89, 106, 103);
        Color tint = green ? Color.FromArgb(230, 246, 239) :
            amber ? Color.FromArgb(255, 244, 223) : Color.FromArgb(240, 244, 243);
        string badge = paused ? "已暂停" : level;
        using (Font title = new Font("Microsoft YaHei UI", 13f * scale, FontStyle.Regular, GraphicsUnit.Pixel))
        using (Font small = new Font("Microsoft YaHei UI", 12f * scale, FontStyle.Regular, GraphicsUnit.Pixel))
        {
            int textWidth = TextRenderer.MeasureText(g, badge, small, new Size(Int32.MaxValue, h),
                LabelFormat & ~TextFormatFlags.EndEllipsis).Width;
            int badgeWidth = Math.Max(Px(66), Math.Min(Px(154), textWidth + Px(34)));
            int bx = Width - Px(7) - badgeWidth;
            int by = Px(6), bh = h - 2 * by;
            using (GraphicsPath shape = RoundBox(new RectangleF(bx, by, badgeWidth, bh), bh / 2f))
            using (Brush fill = new SolidBrush(tint)) g.FillPath(fill, shape);
            int offset = Math.Max(Px(10), (badgeWidth - textWidth - Px(13)) / 2);
            int dot = Px(6);
            using (Brush marker = new SolidBrush(accent))
                g.FillEllipse(marker, bx + offset, (h - dot) / 2f, dot, dot);
            int labelStart = bx + offset + Px(13);
            TextRenderer.DrawText(g, badge, small, new Rectangle(labelStart, 0, Width - labelStart - Px(14), h), accent, LabelFormat);
            using (Pen outline = new Pen(Green, scale * 1.45f))
            {
                outline.LineJoin = LineJoin.Round;
                g.DrawPolygon(outline, new Point[] {
                    new Point(Px(15), Px(14)), new Point(Px(21), Px(14)), new Point(Px(23), Px(16)),
                    new Point(Px(30), Px(16)), new Point(Px(30), Px(26)), new Point(Px(15), Px(26))
                });
            }
            TextRenderer.DrawText(g, project, title, new Rectangle(Px(39), 0, bx - Px(46), h), Ink, LabelFormat);
            if (hasAnswer)
            {
                int y = Px(BarHeight + Gap), ah = Height - y;
                Card(g, y, ah, Px(13));
                TextRenderer.DrawText(g, "本地答案", small, new Rectangle(Px(15), y, Px(57), ah), Green, LabelFormat);
                TextRenderer.DrawText(g, answer, title, new Rectangle(Px(76), y, Width - Px(90), ah), Ink, LabelFormat);
            }
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            started = false;
            repaint.Dispose();
            dismissAnswer.Dispose();
            hint.Dispose();
            menu.Dispose();
        }
        base.Dispose(disposing);
    }
}
