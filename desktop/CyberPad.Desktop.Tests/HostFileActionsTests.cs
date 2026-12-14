using CyberPad.Desktop.Bridge;
using CyberPad.Desktop.Files;
using CyberPad.Desktop.Storage;

namespace CyberPad.Desktop.Tests;

public sealed class HostFileActionsTests : IDisposable
{
    private readonly string _root = Path.Combine(Path.GetTempPath(), "cyberpad-tests-" + Guid.NewGuid().ToString("N"));
    private readonly string _data;
    private readonly string _docs;
    private readonly Control _control;
    private readonly LinkStore _links;
    private readonly OpenRequestQueue _queue = new();
    private readonly HostActions _host;

    public HostFileActionsTests()
    {
        // A Control installs a WinForms sync context on this thread; with no message loop, awaits would never resume.
        var previous = SynchronizationContext.Current;
        _control = new Control();
        SynchronizationContext.SetSynchronizationContext(previous);
        _data = Path.Combine(_root, "data");
        _docs = Path.Combine(_root, "docs");
        Directory.CreateDirectory(_data);
        Directory.CreateDirectory(_docs);
        _links = new LinkStore(_data);
        _links.Load();
        _host = new HostActions(new NoteStore(_data), _links, new LinkedFiles(), _queue, "1.0.0", _control, () => { }, () => { }, _ => { });
    }

    public void Dispose()
    {
        _control.Dispose();
        try
        {
            foreach (var f in Directory.GetFiles(_root, "*", SearchOption.AllDirectories))
                File.SetAttributes(f, FileAttributes.Normal);
            Directory.Delete(_root, recursive: true);
        }
        catch (IOException) { /* best-effort temp cleanup */ }
        catch (UnauthorizedAccessException) { /* best-effort temp cleanup */ }
    }

    private string Doc(string name) => Path.Combine(_docs, name);

    [Fact]
    public async Task Workspace_CreatesNestedFiles_ReusesLinks_AndClosesOnlyTheListing()
    {
        _host.AskWorkspacePath = () => _docs;
        File.WriteAllText(Doc("ignored.exe"), "not a note");
        var root = (await _host.WorkspaceAsync("choose", "", ""))!;
        Assert.Empty(root.Entries);
        Assert.Equal("docs", Assert.Single(root.Trail));
        var after = (await _host.WorkspaceAsync("folder", root.Token, "Progetto"))!;
        var folder = Assert.Single(after.Entries);
        Assert.True(folder.Folder);
        Assert.True(Directory.Exists(Doc("Progetto")));
        await Assert.ThrowsAsync<StoreException>(() => _host.OpenWorkspaceFileAsync(folder.Token));
        await Assert.ThrowsAsync<StoreException>(() => _host.WorkspaceAsync("note", root.Token, "old.md"));
        var sub = (await _host.WorkspaceAsync("enter", folder.Token, ""))!;
        Assert.Equal(new[] { "docs", "Progetto" }, sub.Trail);
        var created = (await _host.WorkspaceAsync("note", sub.Token, "Caffè.md"))!;
        var child = Assert.Single(created.Entries);
        var path = Path.Combine(Doc("Progetto"), child.Name);
        Assert.Equal("", File.ReadAllText(path));
        var opened = (await _host.OpenWorkspaceFileAsync(child.Token))!;
        Assert.False(opened.AlreadyLinked);
        Assert.Equal(child.Name, opened.Name);
        await _host.WriteFileAsync(opened.LinkId, "# First", false);
        Assert.Equal("# First", File.ReadAllText(path));
        await Assert.ThrowsAsync<StoreException>(() => _host.WorkspaceAsync("note", created.Token, child.Name));
        Assert.Equal("# First", File.ReadAllText(path));
        var same = (await _host.OpenWorkspaceFileAsync(child.Token))!;
        Assert.True(same.AlreadyLinked);
        Assert.Equal(opened.LinkId, same.LinkId);
        var back = (await _host.WorkspaceAsync("up", created.Token, ""))!;
        await Assert.ThrowsAsync<StoreException>(() => _host.OpenWorkspaceFileAsync(child.Token));
        await Assert.ThrowsAsync<StoreException>(() => _host.WorkspaceAsync("up", back.Token, ""));
        Assert.Null(await _host.WorkspaceAsync("close", "", ""));
        await Assert.ThrowsAsync<StoreException>(() => _host.WorkspaceAsync("refresh", back.Token, ""));
        await _host.WriteFileAsync(opened.LinkId, "# Still open", false);
        Assert.Equal("# Still open", File.ReadAllText(path));
    }

    [Fact]
    public async Task Workspace_CancelKeepsTheFolder_ChangingItRevokesEntries_DataFolderIsExcluded()
    {
        _host.AskWorkspacePath = () => _root;
        var listing = (await _host.WorkspaceAsync("choose", "", ""))!;
        Assert.Equal("docs", Assert.Single(listing.Entries).Name);
        _host.AskWorkspacePath = () => null;
        Assert.Null(await _host.WorkspaceAsync("choose", "", ""));
        var again = (await _host.WorkspaceAsync("refresh", listing.Token, ""))!;
        _host.AskWorkspacePath = () => _data;
        await Assert.ThrowsAsync<StoreException>(() => _host.WorkspaceAsync("choose", "", ""));
        _host.AskWorkspacePath = () => _docs;
        await _host.WorkspaceAsync("choose", "", "");
        await Assert.ThrowsAsync<StoreException>(() => _host.WorkspaceAsync("enter", again.Entries[0].Token, ""));
    }

    [Theory]
    [InlineData("")]
    [InlineData("..")]
    [InlineData("../bad")]
    [InlineData(@"..\escape")]
    [InlineData(@"C:\outside")]
    [InlineData("bad:stream")]
    [InlineData("bad.")]
    [InlineData("bad ")]
    [InlineData("NUL.md")]
    [InlineData("COM1")]
    [InlineData("aux .txt")]
    [InlineData("bad\u202e.md")]
    public void Workspace_RejectsInvalidChildNames(string name) => Assert.False(WorkspaceDirectory.ValidName(name));


    private async Task<FileLinkResult> SaveAs(string path, LinkFormat? format = null, string text = "hello", string? relink = null)
    {
        _host.AskSavePath = (_, _) => path;
        var r = await _host.SaveAsFileAsync(format ?? LinkFormat.Txt, Path.GetFileName(path), text, relink);
        Assert.NotNull(r);
        return r!;
    }

    [Fact]
    public async Task SaveAs_WritesFile_LinksIt_AndReturnsOnlyTheName()
    {
        var path = Doc("a.txt");
        string? suggested = null;
        _host.AskSavePath = (f, name) => { suggested = name; Assert.Equal(LinkFormat.Txt, f); return path; };
        var r = await _host.SaveAsFileAsync(LinkFormat.Txt, "suggested.txt", "hi", null);
        Assert.Equal("suggested.txt", suggested);
        Assert.Equal("a.txt", r!.Name);
        Assert.Matches("^[0-9a-f]{32}$", r.LinkId);
        Assert.Equal("hi", File.ReadAllText(path));
        Assert.True(_links.TryGet(r.LinkId, out var rec));
        Assert.Equal(path, rec.Path);
    }

    [Fact]
    public async Task SaveAs_Cancelled_ReturnsNull()
    {
        _host.AskSavePath = (_, _) => null;
        Assert.Null(await _host.SaveAsFileAsync(LinkFormat.Txt, "a.txt", "x", null));
        Assert.Equal(0, _links.Count);
    }

    [Fact]
    public async Task SaveAs_RefusesPathLinkedToAnotherNote()
    {
        var path = Doc("a.txt");
        var first = await SaveAs(path);
        _host.AskSavePath = (_, _) => path;
        var ex = await Assert.ThrowsAsync<FileAlreadyLinkedException>(() => _host.SaveAsFileAsync(LinkFormat.Txt, "a.txt", "other", null));
        Assert.Equal(first.LinkId, ex.LinkId);
        Assert.Equal("That file is already linked to another note.", ex.Message);
        Assert.Equal("hello", File.ReadAllText(path)); // not overwritten
    }

    [Fact]
    public async Task SaveAs_RefusesDataFolder()
    {
        var path = Path.Combine(_data, "x.txt");
        _host.AskSavePath = (_, _) => path;
        var ex = await Assert.ThrowsAsync<StoreException>(() => _host.SaveAsFileAsync(LinkFormat.Txt, "x.txt", "t", null));
        Assert.Equal("Choose a folder outside the CyberPad data folder.", ex.Message);
        Assert.False(File.Exists(path));
    }

    [Fact]
    public async Task SaveAs_RefusesUnlistedOrEncryptedMismatch()
    {
        _host.AskSavePath = (_, _) => Doc("a.cpnote");
        await Assert.ThrowsAsync<StoreException>(() => _host.SaveAsFileAsync(LinkFormat.Txt, "a.txt", "t", null));
        _host.AskSavePath = (_, _) => Doc("a.exe");
        await Assert.ThrowsAsync<StoreException>(() => _host.SaveAsFileAsync(LinkFormat.Txt, "a.txt", "t", null));
        Assert.False(File.Exists(Doc("a.cpnote")));
        Assert.False(File.Exists(Doc("a.exe")));
        Assert.Equal(0, _links.Count);
    }

    private static LinkFormat Format(string wire)
    {
        Assert.True(LinkFormat.TryParse(wire, out var f));
        return f;
    }

    [Fact]
    public async Task SaveAs_RequestedPy_PicksTxt_IsAcceptedAndReportedAsTxt()
    {
        string? suggested = null;
        _host.AskSavePath = (f, name) => { Assert.Equal("py", f.Wire); suggested = name; return Doc("x.txt"); };
        var r = await _host.SaveAsFileAsync(Format("py"), "script.py", "print(1)", null);
        Assert.Equal("script.py", suggested);
        Assert.Equal("x.txt", r!.Name);
        Assert.Equal(LinkFormat.Txt, r.Format);
        Assert.Equal("print(1)", File.ReadAllText(Doc("x.txt")));
        Assert.True(_links.TryGet(r.LinkId, out var rec));
        Assert.Equal(LinkFormat.Txt, rec.Format);
    }

    [Fact]
    public async Task SaveAs_RequestedMd_PicksUpperCasePy_IsReportedAsCanonicalPy()
    {
        var r = await SaveAs(Doc("Tool.PY"), LinkFormat.Md, "x = 1\n");
        Assert.Equal("Tool.PY", r.Name);
        Assert.Equal("py", r.Format.Wire);
        var reloaded = new LinkStore(_data);
        reloaded.Load();
        Assert.True(reloaded.TryGet(r.LinkId, out var rec));
        Assert.Equal("py", rec.Format.Wire);
    }

    [Fact]
    public async Task SaveAs_RequestedPy_PicksCpNote_IsRefused()
    {
        _host.AskSavePath = (_, _) => Doc("x.cpnote");
        var ex = await Assert.ThrowsAsync<StoreException>(() => _host.SaveAsFileAsync(Format("py"), "x.py", "t", null));
        Assert.Equal(HostActions.PlainAsCpNoteMessage, ex.Message);
        Assert.False(File.Exists(Doc("x.cpnote")));
        Assert.Equal(0, _links.Count);
    }

    [Theory]
    [InlineData("x.md")]
    [InlineData("x.py")]
    [InlineData("x.txt")]
    public async Task SaveAs_RequestedCpNote_PicksAPlainType_IsRefused(string picked)
    {
        _host.AskSavePath = (_, _) => Doc(picked);
        var ex = await Assert.ThrowsAsync<StoreException>(() => _host.SaveAsFileAsync(LinkFormat.CpNote, "x.cpnote", "{}", null));
        Assert.Equal("Choose a file ending in .cpnote.", ex.Message);
        Assert.False(File.Exists(Doc(picked)));
        Assert.Equal(0, _links.Count);
    }

    [Theory]
    [InlineData("x.exe")]
    [InlineData("x.py.exe")]
    [InlineData("x.lnk")]
    [InlineData("Makefile")]
    [InlineData("x.py:stream")]
    public async Task SaveAs_RequestedMd_PicksAnUnlistedName_IsRefused(string picked)
    {
        _host.AskSavePath = (_, _) => Doc(picked);
        var ex = await Assert.ThrowsAsync<StoreException>(() => _host.SaveAsFileAsync(LinkFormat.Md, "x.md", "t", null));
        Assert.Equal(FilePathPolicy.UnsupportedSaveMessage, ex.Message);
        Assert.Empty(Directory.GetFileSystemEntries(_docs));
        Assert.Equal(0, _links.Count);
    }

    [Fact]
    public void SaveAndOpenMessages_AreDistinct()
    {
        Assert.Equal("CyberPad cannot save that file type. Choose one of the listed types.", FilePathPolicy.UnsupportedSaveMessage);
        Assert.NotEqual(FilePathPolicy.UnsupportedMessage, FilePathPolicy.UnsupportedSaveMessage);
    }

    [Fact]
    public async Task SaveAs_Relink_PlainLinkToCpNote_IsRefused_NothingWritten()
    {
        var first = await SaveAs(Doc("a.txt"), LinkFormat.Txt, "keep");
        _host.AskSavePath = (_, _) => Doc("b.cpnote");
        var ex = await Assert.ThrowsAsync<StoreException>(() => _host.SaveAsFileAsync(LinkFormat.CpNote, "b.cpnote", "{}", first.LinkId));
        Assert.Equal("This note's file type cannot change between encrypted and plain. Unlink the file first.", ex.Message);
        Assert.False(File.Exists(Doc("b.cpnote")));
        Assert.Equal("keep", File.ReadAllText(Doc("a.txt")));
        Assert.True(_links.TryGet(first.LinkId, out var rec));
        Assert.Equal(Doc("a.txt"), rec.Path);
        Assert.Equal(LinkFormat.Txt, rec.Format);
    }

    [Fact]
    public async Task SaveAs_Relink_EncryptedLinkToPlain_IsRefused_NothingWritten()
    {
        var first = await SaveAs(Doc("a.cpnote"), LinkFormat.CpNote, "{}");
        _host.AskSavePath = (_, _) => Doc("b.txt");
        var ex = await Assert.ThrowsAsync<StoreException>(() => _host.SaveAsFileAsync(LinkFormat.Txt, "b.txt", "plain", first.LinkId));
        Assert.Equal(HostActions.RelinkKindMessage, ex.Message);
        Assert.False(File.Exists(Doc("b.txt")));
        Assert.True(_links.TryGet(first.LinkId, out var rec));
        Assert.Equal(Doc("a.cpnote"), rec.Path);
        Assert.True(rec.Format.IsEncrypted);
    }

    [Fact]
    public async Task SaveAs_Relink_EncryptedToEncrypted_StillWorks()
    {
        var first = await SaveAs(Doc("a.cpnote"), LinkFormat.CpNote, "{}");
        var moved = await SaveAs(Doc("b.cpnote"), LinkFormat.CpNote, "{}", relink: first.LinkId);
        Assert.Equal(first.LinkId, moved.LinkId);
        Assert.True(_links.TryGet(first.LinkId, out var rec));
        Assert.Equal(Doc("b.cpnote"), rec.Path);
    }

    /// <summary>
    /// The Save dialog adds the requested extension to a name typed without one (DefaultExt plus the requested pattern
    /// first in every filter entry), and its overwrite question is asked about that full name. The host never adds an
    /// extension itself: a name that still has none could only come from outside the dialog, and is refused.
    /// </summary>
    [Fact]
    public async Task SaveAs_RequestedPy_NameWithoutExtension_DialogAddsPy_HostNeverDoes()
    {
        var filter = FileTypes.SaveDialogFilter(Format("py")).Split('|');
        Assert.Equal("*.py", filter[1].Split(';')[0]);
        Assert.Equal("*.py", filter[3].Split(';')[0]);

        _host.AskSavePath = (_, _) => Doc("x");
        await Assert.ThrowsAsync<StoreException>(() => _host.SaveAsFileAsync(Format("py"), "x.py", "t", null));
        Assert.Empty(Directory.GetFileSystemEntries(_docs));

        var r = await SaveAs(Doc("x.py"), Format("py"), "t");
        Assert.Equal("x.py", r.Name);
        Assert.Equal("py", r.Format.Wire);
    }

    [Fact]
    public async Task SaveAs_TrailingSpace_WritesAndLinksTheNameWindowsUses()
    {
        var r = await SaveAs(Doc("trail.py") + " ", Format("py"), "t");
        Assert.Equal("trail.py", r.Name);
        Assert.True(_links.TryGet(r.LinkId, out var rec));
        Assert.Equal(Doc("trail.py"), rec.Path);
        Assert.Equal(new[] { Doc("trail.py") }, Directory.GetFiles(_docs));
    }

    [Fact]
    public async Task SaveAs_Relink_ToAnotherPlainType_FollowsTheChosenType()
    {
        var first = await SaveAs(Doc("a.md"), LinkFormat.Md, "x");
        var moved = await SaveAs(Doc("a.log"), LinkFormat.Md, "x", relink: first.LinkId);
        Assert.Equal(first.LinkId, moved.LinkId);
        Assert.Equal("log", moved.Format.Wire);
        Assert.True(_links.TryGet(first.LinkId, out var rec));
        Assert.Equal("log", rec.Format.Wire);
    }

    [Fact]
    public async Task Open_ListedScriptType_ReportsItsCanonicalWire()
    {
        File.WriteAllText(Doc("Run.PS1"), "Write-Host hi");
        _host.AskOpenPath = () => Doc("Run.PS1");
        var r = await _host.OpenFileAsync();
        Assert.Equal("ps1", r!.Format.Wire);
        Assert.Equal("Run.PS1", r.Name);
        Assert.Equal("Write-Host hi", r.Text);
    }

    [Fact]
    public async Task SaveAs_Relink_UpdatesExistingLinkId_AndAllowsItsOwnPath()
    {
        var first = await SaveAs(Doc("a.txt"));
        var moved = await SaveAs(Doc("b.txt"), relink: first.LinkId);
        Assert.Equal(first.LinkId, moved.LinkId);
        Assert.Equal(1, _links.Count);
        Assert.True(_links.TryGet(first.LinkId, out var rec));
        Assert.Equal(Doc("b.txt"), rec.Path);

        var again = await SaveAs(Doc("b.txt"), text: "same file", relink: first.LinkId);
        Assert.Equal(first.LinkId, again.LinkId);
        Assert.Equal("same file", File.ReadAllText(Doc("b.txt")));
    }

    [Fact]
    public async Task SaveAs_Relink_UnknownId_Throws()
    {
        _host.AskSavePath = (_, _) => Doc("a.txt");
        await Assert.ThrowsAsync<UnknownLinkException>(() =>
            _host.SaveAsFileAsync(LinkFormat.Txt, "a.txt", "t", new string('a', 32)));
    }

    [Fact]
    public async Task PruneLinks_RemovesOthersAndPersists()
    {
        File.WriteAllText(Doc("old1.txt"), "1");
        File.WriteAllText(Doc("old2.txt"), "2");
        var lf = new LinkedFiles();
        var keepId = _links.Add(lf.ReadNew(Doc("old1.txt"), LinkFormat.Txt).Record);
        var dropId = _links.Add(lf.ReadNew(Doc("old2.txt"), LinkFormat.Txt).Record);

        await _host.PruneLinksAsync(new[] { keepId });

        Assert.True(_links.TryGet(keepId, out _));
        Assert.False(_links.TryGet(dropId, out _));
        var reloaded = new LinkStore(_data);
        reloaded.Load();
        Assert.Equal(1, reloaded.Count);
    }

    [Fact]
    public async Task PruneLinks_NeverRemovesALinkAddedThisSession()
    {
        var created = await SaveAs(Doc("new.txt"));
        File.WriteAllText(Doc("o.txt"), "o");
        _host.AskOpenPath = () => Doc("o.txt");
        var opened = await _host.OpenFileAsync();

        await _host.PruneLinksAsync(Array.Empty<string>());

        Assert.True(_links.TryGet(created.LinkId, out _));
        Assert.True(_links.TryGet(opened!.LinkId, out _));
    }

    [Fact]
    public async Task Open_UsesQueuedPathBeforeDialog()
    {
        File.WriteAllText(Doc("q.md"), "queued");
        _queue.TryEnqueue(Doc("q.md"));
        var asked = false;
        _host.AskOpenPath = () => { asked = true; return null; };
        var r = await _host.OpenFileAsync();
        Assert.False(asked);
        Assert.Equal("queued", r!.Text);
        Assert.Equal("q.md", r.Name);
        Assert.Equal(LinkFormat.Md, r.Format);
        Assert.False(r.AlreadyLinked);
        Assert.Equal(0, _queue.Count);
    }

    [Fact]
    public async Task Open_Cancelled_ReturnsNull()
    {
        _host.AskOpenPath = () => null;
        Assert.Null(await _host.OpenFileAsync());
    }

    [Fact]
    public async Task Open_AlreadyLinked_ReturnsSameLinkId_AndCurrentText()
    {
        var first = await SaveAs(Doc("a.txt"), text: "v1");
        File.WriteAllText(Doc("a.txt"), "v2 edited elsewhere");
        _host.AskOpenPath = () => Doc("a.txt");
        var r = await _host.OpenFileAsync();
        Assert.Equal(first.LinkId, r!.LinkId);
        Assert.True(r.AlreadyLinked);
        Assert.Equal("v2 edited elsewhere", r.Text);
        Assert.Equal(1, _links.Count);
    }

    [Fact]
    public async Task Open_AlreadyLinked_DoesNotAdoptChangedContent()
    {
        var first = await SaveAs(Doc("a.txt"), text: "v1");
        File.WriteAllText(Doc("a.txt"), "v2 edited elsewhere");
        _host.AskOpenPath = () => Doc("a.txt");
        var r = await _host.OpenFileAsync();
        Assert.True(r!.AlreadyLinked);
        Assert.Equal(FileStatus.Changed, (await _host.CheckFilesAsync(new[] { first.LinkId }))[first.LinkId]);
        Assert.Equal(WriteOutcome.Conflict, await _host.WriteFileAsync(first.LinkId, "v1 mine", false));
        Assert.Equal("v2 edited elsewhere", File.ReadAllText(Doc("a.txt")));
    }

    [Fact]
    public async Task ReadFile_DoesNotAdoptChangedContent()
    {
        var link = await SaveAs(Doc("a.txt"), text: "one");
        File.WriteAllText(Doc("a.txt"), "edited elsewhere");
        Assert.Equal("edited elsewhere", await _host.ReadFileAsync(link.LinkId));
        Assert.Equal(FileStatus.Changed, (await _host.CheckFilesAsync(new[] { link.LinkId }))[link.LinkId]);
        Assert.Equal(WriteOutcome.Conflict, await _host.WriteFileAsync(link.LinkId, "mine", false));
        Assert.Equal("edited elsewhere", File.ReadAllText(Doc("a.txt")));

        // Adopting the file's text explicitly (a non-forced write of exactly that text) confirms it.
        Assert.Equal(WriteOutcome.Written, await _host.WriteFileAsync(link.LinkId, "edited elsewhere", false));
        Assert.Equal(FileStatus.Ok, (await _host.CheckFilesAsync(new[] { link.LinkId }))[link.LinkId]);
        Assert.Equal(WriteOutcome.Written, await _host.WriteFileAsync(link.LinkId, "mine", false));
        Assert.Equal("mine", File.ReadAllText(Doc("a.txt")));
    }

    [Fact]
    public async Task ReadFile_TimestampOnlyChange_RefreshesRecord()
    {
        var link = await SaveAs(Doc("a.txt"), text: "one");
        File.SetLastWriteTimeUtc(Doc("a.txt"), DateTime.UtcNow.AddHours(1));
        Assert.Equal("one", await _host.ReadFileAsync(link.LinkId));
        Assert.True(_links.TryGet(link.LinkId, out var rec));
        Assert.Equal(File.GetLastWriteTimeUtc(Doc("a.txt")), rec!.MtimeUtc);
        Assert.Equal(FileStatus.Ok, (await _host.CheckFilesAsync(new[] { link.LinkId }))[link.LinkId]);
    }

    [Fact]
    public async Task Open_RejectsPolicyFailures()
    {
        _queue.TryEnqueue(@"C:\x.exe");
        var q = await Assert.ThrowsAsync<StoreException>(() => _host.OpenFileAsync());
        Assert.Equal(FilePathPolicy.UnsupportedMessage, q.Message);

        _host.AskOpenPath = () => Doc("evil.exe");
        var d = await Assert.ThrowsAsync<StoreException>(() => _host.OpenFileAsync());
        Assert.Equal(FilePathPolicy.UnsupportedMessage, d.Message);
        Assert.Equal(0, _links.Count);
    }

    [Fact]
    public async Task Open_MissingFile_MapsToNotFound()
    {
        _host.AskOpenPath = () => Doc("nope.txt");
        var ex = await Assert.ThrowsAsync<StoreException>(() => _host.OpenFileAsync());
        Assert.Equal("The file could not be found.", ex.Message);

        _host.AskOpenPath = () => Path.Combine(_docs, "no-dir", "nope.txt");
        ex = await Assert.ThrowsAsync<StoreException>(() => _host.OpenFileAsync());
        Assert.Equal("The file could not be found.", ex.Message);
    }

    [Fact]
    public async Task Open_AlreadyLinkedButFileGone_IsNotFound()
    {
        await SaveAs(Doc("a.txt"));
        File.Delete(Doc("a.txt"));
        _host.AskOpenPath = () => Doc("a.txt");
        var ex = await Assert.ThrowsAsync<StoreException>(() => _host.OpenFileAsync());
        Assert.Equal("The file could not be found.", ex.Message);
    }

    [Fact]
    public async Task OpenCompleted_IsRaisedEvenWhenOpenFails()
    {
        var raised = 0;
        _host.OpenCompleted += () => raised++;
        _host.AskOpenPath = () => Doc("evil.exe");
        await Assert.ThrowsAsync<StoreException>(() => _host.OpenFileAsync());
        _host.AskOpenPath = () => null;
        await _host.OpenFileAsync();
        Assert.Equal(2, raised);
    }

    [Fact]
    public async Task WriteAndRead_RoundTrip_AndPersistRefreshedRecord()
    {
        var link = await SaveAs(Doc("a.txt"), text: "one");
        Assert.Equal(WriteOutcome.Written, await _host.WriteFileAsync(link.LinkId, "two", false));
        Assert.Equal("two", File.ReadAllText(Doc("a.txt")));
        Assert.Equal("two", await _host.ReadFileAsync(link.LinkId));
        var status = await _host.CheckFilesAsync(new[] { link.LinkId });
        Assert.Equal(FileStatus.Ok, status[link.LinkId]);

        File.WriteAllText(Doc("a.txt"), "changed elsewhere");
        Assert.Equal(WriteOutcome.Conflict, await _host.WriteFileAsync(link.LinkId, "three", false));
        status = await _host.CheckFilesAsync(new[] { link.LinkId });
        Assert.Equal(FileStatus.Changed, status[link.LinkId]);
        File.Delete(Doc("a.txt"));
        Assert.Null(await _host.ReadFileAsync(link.LinkId));
        Assert.Equal(WriteOutcome.Missing, await _host.WriteFileAsync(link.LinkId, "x", true));
        status = await _host.CheckFilesAsync(new[] { link.LinkId });
        Assert.Equal(FileStatus.Missing, status[link.LinkId]);
    }

    [Fact]
    public async Task Unlink_RemovesRecord_AndLeavesFile()
    {
        var link = await SaveAs(Doc("a.txt"));
        await _host.UnlinkFileAsync(link.LinkId);
        Assert.Equal(0, _links.Count);
        Assert.True(File.Exists(Doc("a.txt")));
    }

    [Fact]
    public async Task Reveal_MissingFile_IsNotFound()
    {
        var link = await SaveAs(Doc("a.txt"));
        File.Delete(Doc("a.txt"));
        var ex = await Assert.ThrowsAsync<StoreException>(() => _host.RevealFileAsync(link.LinkId));
        Assert.Equal("The file could not be found.", ex.Message);
    }

    [Fact]
    public async Task UnknownLinkId_ThrowsUnknownLink()
    {
        var id = new string('f', 32);
        await Assert.ThrowsAsync<UnknownLinkException>(() => _host.WriteFileAsync(id, "t", false));
        await Assert.ThrowsAsync<UnknownLinkException>(() => _host.ReadFileAsync(id));
        await Assert.ThrowsAsync<UnknownLinkException>(() => _host.CheckFilesAsync(new[] { id }));
        await Assert.ThrowsAsync<UnknownLinkException>(() => _host.UnlinkFileAsync(id));
        await Assert.ThrowsAsync<UnknownLinkException>(() => _host.RevealFileAsync(id));
    }

    [Fact]
    public void RevealStartInfo_UsesExplorerFromTheWindowsFolder_AndOneQuotedPath()
    {
        // Explorer splits "/select," on commas: the path must stay one quoted argument.
        var info = HostActions.RevealStartInfo(@"C:\docs, b\x,y.txt");
        Assert.True(Path.IsPathFullyQualified(info.FileName));
        Assert.Equal(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe"), info.FileName);
        Assert.False(info.UseShellExecute);
        Assert.Equal("/select,\"C:\\docs, b\\x,y.txt\"", info.Arguments);
        Assert.Empty(info.ArgumentList);
    }

    [Fact]
    public void RevealStartInfo_RefusesAPathWithAQuote()
    {
        var ex = Assert.Throws<StoreException>(() => HostActions.RevealStartInfo("C:\\a\" /root,C:\\b.txt"));
        Assert.Equal("The folder could not be opened.", ex.Message);
    }

    [Fact]
    public async Task FileOperationInFlight_IsTrueOnlyWhileAWriteRuns()
    {
        var link = await SaveAs(Doc("a.txt"), text: "one");
        using var entered = new ManualResetEventSlim();
        using var release = new ManualResetEventSlim();
        var files = new LinkedFiles(null)
        {
            ReplaceFile = (tmp, path) =>
            {
                entered.Set();
                release.Wait(TimeSpan.FromSeconds(10));
                File.Replace(tmp, path, null);
            },
        };
        var host = new HostActions(new NoteStore(_data), _links, files, _queue, "1.0.0", _control, () => { }, () => { }, _ => { });
        Assert.False(host.IsFileOperationInFlight);

        var write = Task.Run(() => host.WriteFileAsync(link.LinkId, "two", false));
        Assert.True(entered.Wait(TimeSpan.FromSeconds(10)));
        Assert.True(host.IsFileOperationInFlight);
        release.Set();
        Assert.Equal(WriteOutcome.Written, await write);
        Assert.False(host.IsFileOperationInFlight);
    }

    [Fact]
    public async Task FileOperationInFlight_IsClearedAfterFailures()
    {
        var link = await SaveAs(Doc("a.txt"), text: "one");
        var unknown = new string('f', 32);
        await Assert.ThrowsAsync<UnknownLinkException>(() => _host.WriteFileAsync(unknown, "t", false));
        await Assert.ThrowsAsync<UnknownLinkException>(() => _host.ReadFileAsync(unknown));
        await Assert.ThrowsAsync<UnknownLinkException>(() => _host.CheckFilesAsync(new[] { unknown }));
        File.SetAttributes(Doc("a.txt"), FileAttributes.ReadOnly);
        await Assert.ThrowsAsync<StoreException>(() => _host.WriteFileAsync(link.LinkId, "two", true));
        Assert.False(_host.IsFileOperationInFlight);
        Assert.Equal("one", await _host.ReadFileAsync(link.LinkId));
        await _host.CheckFilesAsync(new[] { link.LinkId });
        Assert.False(_host.IsFileOperationInFlight);
    }

    [Fact]
    public async Task WriteFile_LinksJsonPersistFails_NextWriteIsNotAConflict()
    {
        var link = await SaveAs(Doc("a.txt"), text: "one");
        var log = new List<string>();
        var host = new HostActions(new NoteStore(_data), _links, new LinkedFiles(), _queue, "1.0.0", _control, () => { }, () => { }, _ => { }, log.Add);
        var linksPath = Path.Combine(_data, LinkStore.FileName);

        // links.json held exclusively: the file write succeeds, persisting the refreshed record does not.
        using (new FileStream(linksPath, FileMode.Open, FileAccess.Read, FileShare.None))
        {
            Assert.Equal(WriteOutcome.Written, await host.WriteFileAsync(link.LinkId, "two", false));
        }
        Assert.Contains("links: persist failed StoreException", log);
        Assert.Equal("two", File.ReadAllText(Doc("a.txt")));

        // Memory kept the record of the bytes just written, so CyberPad's own write is not taken for a change elsewhere.
        Assert.Equal(WriteOutcome.Written, await host.WriteFileAsync(link.LinkId, "three", false));
        Assert.Equal("three", File.ReadAllText(Doc("a.txt")));
        Assert.Equal(FileStatus.Ok, (await host.CheckFilesAsync(new[] { link.LinkId }))[link.LinkId]);

        // The next successful persist wrote the current record.
        var reloaded = new LinkStore(_data);
        reloaded.Load();
        Assert.True(reloaded.TryGet(link.LinkId, out var onDisk));
        Assert.True(_links.TryGet(link.LinkId, out var inMemory));
        Assert.Equal(inMemory, onDisk);
    }

    [Fact]
    public async Task MatchesLastWrite_AfterAWrite_TheSameTextMatchesAndOtherTextDoesNot()
    {
        var link = await SaveAs(Doc("a.txt"), text: "one");
        Assert.True(await _host.MatchesLastWriteAsync(link.LinkId, "one"));
        Assert.Equal(WriteOutcome.Written, await _host.WriteFileAsync(link.LinkId, "two\nlines", false));
        Assert.True(await _host.MatchesLastWriteAsync(link.LinkId, "two\nlines"));
        Assert.False(await _host.MatchesLastWriteAsync(link.LinkId, "one"));
        Assert.False(await _host.MatchesLastWriteAsync(link.LinkId, "two\nlines "));
    }

    [Fact]
    public async Task MatchesLastWrite_CrlfBomRecord_MatchesTheLfNoteText()
    {
        var path = Doc("crlf.txt");
        File.WriteAllBytes(path, new byte[] { 0xEF, 0xBB, 0xBF }.Concat(System.Text.Encoding.UTF8.GetBytes("a\r\nb\r\nc")).ToArray());
        _host.AskOpenPath = () => path;
        var opened = await _host.OpenFileAsync();
        Assert.Equal("a\nb\nc", opened!.Text);
        Assert.True(await _host.MatchesLastWriteAsync(opened.LinkId, "a\nb\nc"));
        Assert.False(await _host.MatchesLastWriteAsync(opened.LinkId, "a\nb\nd"));
    }

    [Fact]
    public async Task MatchesLastWrite_AfterAnExternalEdit_TheOldNoteTextStillMatches_AndNothingIsReadOrWritten()
    {
        var link = await SaveAs(Doc("a.txt"), text: "mine");
        File.WriteAllText(Doc("a.txt"), "edited elsewhere");
        var before = File.GetLastWriteTimeUtc(Doc("a.txt"));
        Assert.True(await _host.MatchesLastWriteAsync(link.LinkId, "mine"));
        Assert.False(await _host.MatchesLastWriteAsync(link.LinkId, "edited elsewhere"));
        Assert.Equal("edited elsewhere", File.ReadAllText(Doc("a.txt")));
        Assert.Equal(before, File.GetLastWriteTimeUtc(Doc("a.txt")));
        Assert.Equal(FileStatus.Changed, (await _host.CheckFilesAsync(new[] { link.LinkId }))[link.LinkId]);
    }

    [Fact]
    public async Task MatchesLastWrite_UnencodableText_IsFalse_AndUnknownLinkThrows()
    {
        var link = await SaveAs(Doc("a.txt"), text: "one");
        Assert.False(await _host.MatchesLastWriteAsync(link.LinkId, "bad " + char.ConvertFromUtf32(0x1F600)[0] + " surrogate"));
        await Assert.ThrowsAsync<UnknownLinkException>(() => _host.MatchesLastWriteAsync(new string('0', 32), "one"));
    }

    [Fact]
    public async Task MatchesLastWrite_CpNote_MatchesTheEnvelopeText()
    {
        var link = await SaveAs(Doc("n.cpnote"), LinkFormat.CpNote, "{\"app\":\"cyberpad\"}");
        Assert.True(await _host.MatchesLastWriteAsync(link.LinkId, "{\"app\":\"cyberpad\"}"));
        Assert.False(await _host.MatchesLastWriteAsync(link.LinkId, "{}"));
    }
}
