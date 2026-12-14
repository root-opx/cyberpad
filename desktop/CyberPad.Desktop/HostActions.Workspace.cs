using CyberPad.Desktop.Bridge;
using CyberPad.Desktop.Files;

namespace CyberPad.Desktop;

public sealed partial class HostActions
{
    // All operations on the listing go through the dispatcher's workspace gate.
    private WorkspaceDirectory? _workspace;
    internal Func<string?>? AskWorkspacePath { get; set; }

    public async Task<WorkspaceListing?> WorkspaceAsync(string action, string token, string name)
    {
        if (action == "close") { _workspace?.Close(); return null; }
        var workspace = _workspace ??= new WorkspaceDirectory(DataDir);
        if (action != "choose")
            return await Task.Run(() => workspace.Navigate(action, token, name)).ConfigureAwait(false);
        var path = AskWorkspacePath is { } pick ? pick()
            : await RunDialogAsync(() =>
            {
                using var dialog = new FolderBrowserDialog
                {
                    Description = "Choose a CyberPad workspace",
                    UseDescriptionForTitle = true,
                    ShowNewFolderButton = true,
                };
                return dialog.ShowDialog(_ui) == DialogResult.OK ? dialog.SelectedPath : null;
            }, "Another dialog is already open.").ConfigureAwait(false);
        if (path is null) return null;
        return await Task.Run(() => workspace.Choose(path)).ConfigureAwait(false);
    }

    public async Task<FileOpenResult?> OpenWorkspaceFileAsync(string token)
    {
        var path = await Task.Run(() => (_workspace ?? throw new InvalidOperationException()).FilePath(token)).ConfigureAwait(false);
        return await OpenChosenFileAsync(path).ConfigureAwait(false);
    }
}
