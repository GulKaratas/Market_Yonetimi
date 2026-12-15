namespace MarketApi.Models;

/// <summary>Tek satırlık uygulama ayarı (Id = 1).</summary>
public class StoreSettings
{
    public int Id { get; set; }

    public required string MarketName { get; set; }

    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}