using System.ComponentModel.DataAnnotations;
using MarketApi.Models;

namespace MarketApi.DTOs;

public record MarketPriceResponse(
    Guid Id,
    Guid? ProductId,
    string Barcode,
    string MarketName,
    decimal Price,
    string Currency,
    DateTime LastUpdated,
    string Source);

public class CreateMarketPriceDto
{
    public Guid? ProductId { get; set; }

    [Required(ErrorMessage = "Barkod zorunludur.")]
    public string Barcode { get; set; } = "";

    [Required(ErrorMessage = "Market adı zorunludur.")]
    [StringLength(100, MinimumLength = 1)]
    public string MarketName { get; set; } = "";

    public decimal Price { get; set; }

    public string? Currency { get; set; }

    public string? Source { get; set; }
}

public record CategoryResponse(Guid Id, string Name);

public class CreateCategoryDto
{
    [Required(ErrorMessage = "Kategori adı zorunludur.")]
    [StringLength(100, MinimumLength = 1)]
    public string Name { get; set; } = "";
}

public class StoreSettingsDto
{
    [Required(ErrorMessage = "Market adı zorunludur.")]
    [StringLength(100, MinimumLength = 1)]
    public string MarketName { get; set; } = "";
}

public static class MarketMapping
{
    public static MarketPriceResponse ToResponse(this MarketPrice price) =>
        new(
            price.Id,
            price.ProductId,
            price.Barcode,
            price.MarketName,
            price.Price,
            price.Currency,
            price.LastUpdated,
            price.Source);

    public static CategoryResponse ToResponse(this Category category) =>
        new(category.Id, category.Name);
}