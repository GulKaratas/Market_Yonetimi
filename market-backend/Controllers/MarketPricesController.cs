using MarketApi.Data;
using Microsoft.AspNetCore.Authorization;
using MarketApi.DTOs;
using MarketApi.Models;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace MarketApi.Controllers;

[ApiController]
[Route("api/market-prices")]
public class MarketPricesController : ControllerBase
{
    private readonly MarketDbContext _db;

    public MarketPricesController(MarketDbContext db)
    {
        _db = db;
    }

    /// <summary>Barkoda göre rakip market fiyatları (fiyat karşılaştırma).</summary>
    [HttpGet]
    public async Task<ActionResult<IEnumerable<MarketPriceResponse>>> GetByBarcode(
        [FromQuery] string? barcode)
    {
        if (string.IsNullOrWhiteSpace(barcode))
        {
            return BadRequest(new { message = "Barkod parametresi zorunludur." });
        }
        var code = barcode.Trim();
        var prices = await _db.MarketPrices
            .Where(m => m.Barcode == code)
            .OrderBy(m => m.Price)
            .ToListAsync();
        return Ok(prices.Select(m => m.ToResponse()).ToList());
    }

    [HttpGet("{id:guid}")]
    public async Task<ActionResult<MarketPriceResponse>> GetById(Guid id)
    {
        var price = await _db.MarketPrices.FindAsync(id);
        if (price is null)
        {
            return NotFound(new { message = "Market fiyatı bulunamadı." });
        }
        return Ok(price.ToResponse());
    }

    [Authorize]
    [HttpPost]
    public async Task<ActionResult<MarketPriceResponse>> Create(CreateMarketPriceDto dto)
    {
        if (dto.Price <= 0)
        {
            return BadRequest(new { message = "Fiyat 0’dan büyük olmalı." });
        }

        var barcode = dto.Barcode?.Trim() ?? "";
        if (dto.ProductId is { } productId)
        {
            var product = await _db.Products.FindAsync(productId);
            if (product is null)
            {
                return NotFound(new { message = "Ürün bulunamadı." });
            }
            if (barcode.Length == 0)
            {
                barcode = product.Barcode;
            }
        }
        if (barcode.Length == 0)
        {
            return BadRequest(new { message = "Barkod zorunludur." });
        }

        var price = new MarketPrice
        {
            ProductId = dto.ProductId,
            Barcode = barcode,
            MarketName = dto.MarketName.Trim(),
            Price = dto.Price,
            Currency = string.IsNullOrWhiteSpace(dto.Currency) ? "TRY" : dto.Currency.Trim(),
            LastUpdated = DateTime.UtcNow,
            Source = string.IsNullOrWhiteSpace(dto.Source) ? "api" : dto.Source.Trim(),
        };

        _db.MarketPrices.Add(price);
        await _db.SaveChangesAsync();
        return CreatedAtAction(nameof(GetById), new { id = price.Id }, price.ToResponse());
    }
}