using CyberPad.Desktop.Bridge;

namespace CyberPad.Desktop.Tests;

public class HostThemeTests
{
    [Theory]
    [InlineData("neon", HostTheme.Neon)]
    [InlineData("amber", HostTheme.Amber)]
    [InlineData("terminal", HostTheme.Terminal)]
    [InlineData("light", HostTheme.Light)]
    [InlineData("dark", HostTheme.Dark)]
    public void TryParse_AcceptsTheFiveNames(string name, HostTheme expected)
    {
        Assert.True(HostThemes.TryParse(name, out var t));
        Assert.Equal(expected, t);
    }

    [Theory]
    [InlineData(null)] [InlineData("")] [InlineData("Neon")] [InlineData("NEON")] [InlineData(" neon")]
    [InlineData("neon ")] [InlineData("solarized")] [InlineData("system")]
    [InlineData("Light")] [InlineData("DARK")] [InlineData(" light")] [InlineData("light ")] [InlineData("0")] [InlineData("#191338")] [InlineData("neon\0")]
    public void TryParse_RejectsEverythingElse(string? name) => Assert.False(HostThemes.TryParse(name, out _));

    [Theory]
    [InlineData(HostTheme.Neon, 0x2B1A16, 0xF9EDEE, 0x49322B)]
    [InlineData(HostTheme.Amber, 0x08151F, 0x75CCFF, 0x15364F)]
    [InlineData(HostTheme.Terminal, 0x031203, 0x66FF33, 0x103D0D)]
    [InlineData(HostTheme.Light, 0xFAF5F3, 0x36231D, 0xE7DBD6)]
    [InlineData(HostTheme.Dark, 0x241D19, 0xF6F1EE, 0x443731)]
    public void ColorsFor_MatchTheCssTokens_AsColorRefs(HostTheme theme, int caption, int text, int border)
    {
        var c = HostThemes.ColorsFor(theme);
        Assert.Equal(caption, HostThemes.ToColorRef(c.Caption));
        Assert.Equal(text, HostThemes.ToColorRef(c.Text));
        Assert.Equal(border, HostThemes.ToColorRef(c.Border));
    }

    [Theory]
    [InlineData(HostTheme.Neon, 0x201310)]
    [InlineData(HostTheme.Amber, 0x06111A)]
    [InlineData(HostTheme.Terminal, 0x010801)]
    [InlineData(HostTheme.Light, 0xFEFCFC)]
    [InlineData(HostTheme.Dark, 0x1C1714)]
    public void BackgroundFor_MatchesTheCssVoidToken_AsColorRefs(HostTheme theme, int expected) =>
        Assert.Equal(expected, HostThemes.ToColorRef(HostThemes.BackgroundFor(theme)));

    [Theory]
    [InlineData(HostTheme.Neon, true)]
    [InlineData(HostTheme.Amber, true)]
    [InlineData(HostTheme.Terminal, true)]
    [InlineData(HostTheme.Light, false)]
    [InlineData(HostTheme.Dark, true)]
    public void UsesDarkCaption_IsOffOnlyForLight(HostTheme theme, bool expected) =>
        Assert.Equal(expected, HostThemes.UsesDarkCaption(theme));

    [Fact]
    public void Apply_WithAnInvalidWindowHandle_DoesNotThrow()
    {
        var log = new List<string>();
        TitleBar.Apply(IntPtr.Zero, HostTheme.Amber, log.Add);
        Assert.DoesNotContain(log, l => l.Contains('#') || l.Contains('\\'));
    }
}
