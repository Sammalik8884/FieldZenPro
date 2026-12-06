using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace MyTechERP.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class Round1_CompanySettings_Priority_NotDone : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // ── CompanySettings table (single-row business identity) ──────────
            migrationBuilder.CreateTable(
                name: "CompanySettings",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false, defaultValue: 1),
                    CompanyName = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: false, defaultValue: ""),
                    Address = table.Column<string>(type: "nvarchar(300)", maxLength: 300, nullable: false, defaultValue: ""),
                    City = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false, defaultValue: ""),
                    State = table.Column<string>(type: "nvarchar(50)", maxLength: 50, nullable: false, defaultValue: ""),
                    Zip = table.Column<string>(type: "nvarchar(20)", maxLength: 20, nullable: false, defaultValue: ""),
                    Phone = table.Column<string>(type: "nvarchar(30)", maxLength: 30, nullable: false, defaultValue: ""),
                    CompanyEmail = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: false, defaultValue: ""),
                    ChaseListEmail = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: false, defaultValue: ""),
                    TaxRate = table.Column<decimal>(type: "decimal(6,4)", nullable: false, defaultValue: 0.055m),
                    SumUpPaymentUrl = table.Column<string>(type: "nvarchar(500)", maxLength: 500, nullable: false, defaultValue: ""),
                    NoShowLaborFee = table.Column<decimal>(type: "decimal(18,2)", nullable: false, defaultValue: 45.00m),
                    NoShowTruckFee = table.Column<decimal>(type: "decimal(18,2)", nullable: false, defaultValue: 40.00m),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2", nullable: false, defaultValueSql: "GETUTCDATE()")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_CompanySettings", x => x.Id);
                });

            // Insert default row so the settings screen always has something to show
            migrationBuilder.InsertData(
                table: "CompanySettings",
                columns: new[] { "Id", "CompanyName", "Address", "City", "State", "Zip", "Phone",
                                  "CompanyEmail", "ChaseListEmail", "TaxRate", "SumUpPaymentUrl",
                                  "NoShowLaborFee", "NoShowTruckFee", "UpdatedAt" },
                values: new object[] { 1, "Acumen Mobile Equipment Service", "", "Portland", "ME", "",
                                       "", "", "", 0.055m, "", 45.00m, 40.00m, DateTime.UtcNow });

            // ── WorkOrder: add IsPriority flag ────────────────────────────────
            migrationBuilder.AddColumn<bool>(
                name: "IsPriority",
                table: "WorkOrders",
                type: "bit",
                nullable: false,
                defaultValue: false);

            // ── WorkOrder: add ServiceRequested field ─────────────────────────
            migrationBuilder.AddColumn<string>(
                name: "ServiceRequested",
                table: "WorkOrders",
                type: "nvarchar(500)",
                maxLength: 500,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(name: "CompanySettings");
            migrationBuilder.DropColumn(name: "IsPriority", table: "WorkOrders");
            migrationBuilder.DropColumn(name: "ServiceRequested", table: "WorkOrders");
        }
    }
}
