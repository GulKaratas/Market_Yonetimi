using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using MarketApi.Data;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace MarketApi.Tests;

public class Factory : WebApplicationFactory<Program>
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.ConfigureServices(services =>
        {
            services.RemoveAll<DbContextOptions<MarketDbContext>>();
            services.RemoveAll<DbContextOptions>();
            services.AddDbContext<MarketDbContext>(options =>
                options.UseSqlServer(
                    "Server=(localdb)\\MSSQLLocalDB;Database=MarketDbTests;Trusted_Connection=True;TrustServerCertificate=True"));
        });
    }
}

public class ApiTests : IClassFixture<Factory>
{
    private readonly HttpClient _client;

    public ApiTests(Factory factory)
    {
        _client = factory.CreateClient();
    }

    [Fact]
    public async Task Products_AreSeeded()
    {
        var products = await _client.GetFromJsonAsync<JsonElement>("/api/products");
        Assert.True(products.GetArrayLength() >= 16);
    }

    [Fact]
    public async Task GetByBarcode_ReturnsProduct()
    {
        var product = await _client.GetFromJsonAsync<JsonElement>(
            "/api/products/barcode/5449000000996");
        Assert.Equal("Coca-Cola 1 L", product.GetProperty("name").GetString());
        Assert.Equal(45.00m, product.GetProperty("salePrice").GetDecimal());
    }

    [Fact]
    public async Task GetByBarcode_Missing_Returns404()
    {
        var response = await _client.GetAsync("/api/products/barcode/0000000000000");
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task MarketPrices_ByBarcode_ReturnsFiveRows()
    {
        var prices = await _client.GetFromJsonAsync<JsonElement>(
            "/api/market-prices?barcode=5449000000996");
        Assert.Equal(5, prices.GetArrayLength());
        Assert.True(prices[0].GetProperty("price").GetDecimal() <=
                    prices[4].GetProperty("price").GetDecimal());
    }

    [Fact]
    public async Task Create_WithoutToken_Returns401()
    {
        var response = await _client.PostAsJsonAsync("/api/products", new
        {
            name = "Test Ürünü",
            barcode = "8699999999999",
            brand = "Test",
            category = "Diğer",
            unit = "Adet",
            purchasePrice = 10m,
            salePrice = 15m,
            stockQuantity = 3m,
        });
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task Create_DuplicateBarcode_WithToken_Returns409()
    {
        var token = await LoginForTokenAsync();
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/products")
        {
            Content = JsonContent.Create(new
            {
                name = "Kopya Ürün",
                barcode = "5449000000996",
                brand = "Test",
                category = "İçecek",
                unit = "Adet",
                purchasePrice = 10m,
                salePrice = 15m,
                stockQuantity = 1m,
            }),
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        var response = await _client.SendAsync(request);
        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
    }

    [Fact]
    public async Task Login_WrongPassword_Returns401()
    {
        var response = await _client.PostAsJsonAsync("/api/auth/login", new
        {
            email = "demo@market.local",
            password = "yanlis-sifre",
        });
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    private async Task<string> LoginForTokenAsync()
    {
        var response = await _client.PostAsJsonAsync("/api/auth/login", new
        {
            email = "demo@market.local",
            password = "Demo123!",
        });
        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        return body.GetProperty("token").GetString()!;
    }
}