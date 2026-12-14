using CyberPad.Desktop.Storage;

namespace CyberPad.Desktop.Files;

public sealed record WorkspaceEntry(string Token, string Name, bool Folder);
public sealed record WorkspaceListing(string Token, string[] Trail, WorkspaceEntry[] Entries, bool Truncated);

/// <summary>One selected root. The page can address only members of the last listing, never a path.</summary>
internal sealed class WorkspaceDirectory(string dataDir)
{
    internal const int Limit = 1000;
    private readonly Dictionary<string, WorkspaceEntry> _entries = new(StringComparer.Ordinal);
    private DirectoryInfo? _root;
    private DirectoryInfo? _current;
    private string? _token;

    private static StoreException Missing() => new("This folder has changed. Refresh it or choose it again.");
    private static string Token() => Guid.NewGuid().ToString("N");

    internal static bool ValidName(string name)
    {
        if (name.Length is < 1 or > 120 || name != name.Trim() || name.EndsWith('.')
            || name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0
            || name.Any(c => char.IsControl(c) || char.GetUnicodeCategory(c) == System.Globalization.UnicodeCategory.Format))
            return false;
        string stem = name.Split('.')[0].TrimEnd().ToUpperInvariant();
        return stem is not ("CON" or "NUL" or "PRN" or "AUX" or "CONIN$" or "CONOUT$")
            && !(stem.Length == 4 && (stem.StartsWith("COM", StringComparison.Ordinal)
                || stem.StartsWith("LPT", StringComparison.Ordinal)) && "0123456789¹²³".Contains(stem[3]));
    }

    private static bool IsLink(FileSystemInfo item)
    {
        item.Refresh();
        return !item.Exists || (item.Attributes & FileAttributes.ReparsePoint) != 0;
    }

    private void Check(DirectoryInfo dir, DirectoryInfo root)
    {
        var relative = Path.GetRelativePath(root.FullName, dir.FullName);
        if (Path.IsPathRooted(relative) || relative == ".." || relative.StartsWith(".." + Path.DirectorySeparatorChar, StringComparison.Ordinal))
            throw Missing();
        if (HostActions.IsInsideDataDir(dir.FullName, dataDir)) throw new StoreException(HostActions.DataFolderMessage);
        for (DirectoryInfo? ancestor = dir; ancestor != null; ancestor = ancestor.Parent)
            if (IsLink(ancestor)) throw Missing();
    }

    internal void Close()
    {
        _root = _current = null;
        _token = null;
        _entries.Clear();
    }

    internal WorkspaceListing Choose(string path)
    {
        var dir = new DirectoryInfo(path);
        return List(dir, dir);
    }

    private WorkspaceListing List(DirectoryInfo root, DirectoryInfo dir)
    {
        Check(dir, root);
        var entries = new List<WorkspaceEntry>();
        bool truncated = false;
        int scanned = 0;
        foreach (var item in dir.EnumerateFileSystemInfos())
        {
            if (++scanned > 10000 || entries.Count == Limit) { truncated = true; break; }
            if (IsLink(item) || HostActions.IsInsideDataDir(item.FullName, dataDir)) continue;
            bool folder = item is DirectoryInfo;
            if (!folder && !FilePathPolicy.TryNormalize(item.FullName, out _, out _)) continue;
            if (item.Name.Length > 255 || item.Name.Any(char.IsControl)) continue;
            entries.Add(new WorkspaceEntry(Token(), item.Name, folder));
        }

        string relative = Path.GetRelativePath(root.FullName, dir.FullName);
        var rootName = root.Parent is null ? root.FullName.TrimEnd('\\', '/').Split('\\').Last() : root.Name;
        var trail = new List<string> { rootName };
        if (relative != ".") trail.AddRange(relative.Split(Path.DirectorySeparatorChar));
        _root = root;
        _current = dir;
        _token = Token();
        _entries.Clear();
        foreach (var entry in entries) _entries.Add(entry.Token, entry);
        return new WorkspaceListing(_token, trail.ToArray(), entries.ToArray(), truncated);
    }

    internal WorkspaceListing Navigate(string action, string token, string name)
    {
        if (_current is not { } dir || _root is not { } root) throw Missing();
        Check(dir, root);
        if (action == "enter")
        {
            if (!_entries.TryGetValue(token, out var item) || !item.Folder) throw Missing();
            return List(root, new DirectoryInfo(Path.Combine(dir.FullName, item.Name)));
        }
        if (_token != token) throw Missing();
        if (action == "up")
        {
            if (dir.FullName == root.FullName || dir.Parent is null) throw Missing();
            return List(root, dir.Parent);
        }
        if (action == "refresh") return List(root, dir);
        if (action is not ("folder" or "note") || !ValidName(name)) throw new StoreException("Choose a valid name.");
        if (action == "note" && !name.EndsWith(".md", StringComparison.OrdinalIgnoreCase)) throw new StoreException("Choose a Markdown name.");
        var path = Path.Combine(dir.FullName, name);
        if (HostActions.IsInsideDataDir(path, dataDir)) throw new StoreException(HostActions.DataFolderMessage);
        if (File.Exists(path) || Directory.Exists(path)) throw new StoreException("That name is already in use.");
        if (action == "folder") Directory.CreateDirectory(path);
        else { using var file = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None); }
        return List(root, dir);
    }

    internal string FilePath(string token)
    {
        if (_current is not { } dir || _root is not { } root || !_entries.TryGetValue(token, out var item) || item.Folder)
            throw Missing();
        Check(dir, root);
        var file = new FileInfo(Path.Combine(dir.FullName, item.Name));
        if (IsLink(file) || HostActions.IsInsideDataDir(file.FullName, dataDir)) throw Missing();
        return file.FullName;
    }
}
